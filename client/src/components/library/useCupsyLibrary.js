import {uploadBatch,uploadSummary} from './uploadBatch'
import {useCallback,useEffect,useRef,useState} from 'react'
import axios from 'axios'
import askConfirm from '../ui/askConfirm'
import {awaitReady,canReference,deleteFailure,deleteMessage,isRemoteOnly,needsImport,splitDeleteIds} from '../../lib/cupsyRemote'
export const CUPSY_PAGE_SIZE=30
const terminal=new Set(['active','failed','deleted'])
export const cupsyLibraryItem=asset=>({key:`cupsy:${asset.id}`,selection:{source:'cupsy',id:String(asset.id)},asset:{id:String(asset.id),name:asset.name||`Asset ${asset.id}`,kind:asset.kind,url:asset.content_url,mime_type:asset.mime_type,size_bytes:asset.size_bytes,...(needsImport(asset)?{slowThumbnail:true}:{})},thumbnail_url:asset.thumbnail_url,viewable:asset.status==='active',available:canReference(asset),remote:asset})
const PENDING_RETRY=1500,OUTAGE_RETRY=5000,SEARCH_DELAY=250
const prepareFile=(asset,options)=>awaitReady(()=>axios.post(`/api/cupsy/remote-assets/${asset.external_asset_id}/prepare`),options)
// Preview pages for files that are not on this machine: the viewer waits for `prepare` before it loads the address.
export const previewAsset=item=>needsImport(item.remote)?{...item.asset,prepare:signal=>prepareFile(item.remote,{signal})}:item.asset
const READING='正在从 Cupsy 读取文件…'
const message=e=>e?.response?.data?.error||e.message||'Cupsy 素材操作失败'
export default function useCupsyLibrary({kind,query:typed}){
 // One request per pause in typing, not per key.
 const [query,setQuery]=useState(typed)
 useEffect(()=>{if(query===typed)return;const timer=setTimeout(()=>setQuery(typed),SEARCH_DELAY);return()=>clearTimeout(timer)},[typed,query])
 const [assets,setAssets]=useState([]),[total,setTotal]=useState(0),[counts,setCounts]=useState({}),[offset,setOffset]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[sourceReady,setSourceReady]=useState(false),[selected,setSelected]=useState([]),[error,setError]=useState(''),[queryError,setQueryError]=useState(''),[pollError,setPollError]=useState(''),[notice,setNotice]=useState(''),[remote,setRemote]=useState(null),[waiting,setWaiting]=useState(false),[revision,setRevision]=useState({n:0,fresh:false})
 const reload=(fresh=false)=>setRevision(v=>({n:v.n+1,fresh})),freshRead=useRef(0)
 const session=useRef(null),tail=useRef(Promise.resolve()),lock=useRef(false),requestCount=useRef(0)
 const request=useCallback(async(params,poll=false)=>{const owner=session.current;if(!owner?.active||poll&&(document.hidden||requestCount.current))return null;requestCount.current++;const operation=tail.current.catch(()=>{}).then(async()=>{if(!owner.active||poll&&document.hidden)return null;const {data}=await axios.get('/api/cupsy/assets',{params,signal:owner.controller.signal});return owner.active?data:null});tail.current=operation;try{return await operation}finally{requestCount.current--}},[])
 const filters={...(kind!=='all'?{kind}:{}),...(query?{q:query}:{})}
 function show(data){if(!data)return;setPollError('');setAssets(data.assets||[]);setTotal(data.total??0);setCounts(data.kind_counts||{});setSourceReady(data.source_ready!==false);setRemote(data.remote||null);setSelected(current=>current.map(asset=>data.assets?.find(a=>a.id===asset.id)||asset))}
 useEffect(()=>{const owner={active:true,controller:new AbortController()};session.current=owner;setLoading(true);setQueryError('');setAssets([]);setTotal(0);setCounts({});const fresh=revision.fresh&&freshRead.current!==revision.n;freshRead.current=revision.n;request({...filters,limit:CUPSY_PAGE_SIZE,offset,...(fresh?{refresh:1}:{})}).then(show).catch(e=>{if(owner.active)setQueryError(message(e))}).finally(()=>{if(owner.active)setLoading(false)});return()=>{owner.active=false;owner.controller.abort()}},[kind,query,offset,revision,request])
 useEffect(()=>{const ids=[...new Set([...assets,...selected].filter(a=>!terminal.has(a.status)&&!isRemoteOnly(a)).map(a=>a.id))];if(!ids.length||busy)return;let stopped=false,timer,polling=false;const schedule=()=>{clearTimeout(timer);if(!stopped&&!document.hidden&&!polling)timer=setTimeout(poll,3000)};async function poll(){polling=true;try{const updates=new Map(),missing=new Set();for(let i=0;i<ids.length;i+=100){const data=await request({ids:ids.slice(i,i+100).join(',')},true);if(!data||stopped)break;for(const asset of data.assets||[])updates.set(asset.id,asset);for(const id of data.missing_ids||[])missing.add(Number(id))}if(!stopped){setPollError('');const merge=items=>items.filter(a=>!missing.has(a.id)).map(a=>updates.get(a.id)||a);setAssets(merge);setSelected(merge);if(missing.size)reload()}}catch{if(!stopped)setPollError('状态更新暂时中断，可刷新重试。')}finally{polling=false;schedule()}}document.addEventListener('visibilitychange',schedule);schedule();return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',schedule)}},[assets,selected,busy,request])
 // The server is still reading the account: ask again quietly, keeping what is already shown.
 useEffect(()=>{if(remote?.state!=='pending'||loading||busy)return;const owner=session.current,timer=setTimeout(()=>request({...filters,limit:CUPSY_PAGE_SIZE,offset}).then(show).catch(()=>{if(owner.active){setPollError('暂时无法更新，正在自动重试。');setRemote(value=>({...value,retried:true}))}}),remote.retried?OUTAGE_RETRY:PENDING_RETRY);return()=>clearTimeout(timer)},[remote,loading,busy])
 function filterChanged(){setError('');setOffset(0)}
 async function run(operation){if(lock.current)return;lock.current=true;setBusy(true);setError('');const owner=session.current;try{await operation()}catch(e){if(owner?.active)setError(message(e))}finally{lock.current=false;if(session.current?.active){setBusy(false);setWaiting(false);setNotice(text=>text===READING?'':text)}}}
 function toggle(asset){if(lock.current)return;setError('');setSelected(current=>current.some(a=>a.id===asset.id)?current.filter(a=>a.id!==asset.id):[...current,asset])}
 async function selectAll(){await run(async()=>{const data=await request(filters);if(data?.remote?.state==='pending')throw new Error('仍在读取 Cupsy 账户，请稍后再全选');if(data)setSelected(data.assets||[])})}
 async function upload(files){await run(async()=>{const result=await uploadBatch(files,async file=>{const body=new FormData();body.append('file',file);await axios.post('/api/cupsy/assets',body,{timeout:300000})});setNotice(uploadSummary(result));if(files.length){setOffset(0);reload()}if(result.error)throw result.error})}
 async function remove(items=selected){if(!items.length||!await askConfirm({title:'删除 Cupsy 远端素材',message:deleteMessage(items),confirmLabel:'永久删除',danger:true}))return;await run(async()=>{const removed=new Set(),failed=[];try{for(let i=0;i<items.length;i+=100){const {data}=await axios.post('/api/cupsy/assets/bulk-delete',splitDeleteIds(items.slice(i,i+100)),{timeout:600000});for(const id of [...data.deleted_ids||[],...data.missing_ids||[]])removed.add(id);failed.push(...data.failed||[])}if(failed.length)throw new Error(deleteFailure(removed.size,failed));setNotice(`已删除 ${removed.size} 个远端素材`)}finally{setSelected(current=>current.filter(a=>!removed.has(a.id)));setOffset(0);reload()}})}
 // The dialog can be closed while a file is being read; `active` then ends the wait and yields null.
 const waitOptions=()=>({active:()=>!!session.current?.active,onWait:()=>{setWaiting(true);setNotice(READING)}})
 // Make sure files that are not on this machine can be downloaded. Returns false once the page is closed.
 async function ready(items){for(const {remote:asset} of items)if(needsImport(asset)&&!await prepareFile(asset,waitOptions()))return false;return true}
 // Remote-only items get a local record (download only, never re-uploaded) before anything can reference them.
 async function prepare(items){
  const records=new Map()
  for(const {remote:asset} of items)if(needsImport(asset)){
   const data=await awaitReady(()=>axios.post('/api/cupsy/remote-assets/import',{external_ids:[asset.external_asset_id]}),waitOptions())
   if(!data)return null
   records.set(asset.id,{...asset,...data.assets[asset.external_asset_id],local:true})
  }
  // Identical content may already be recorded under another remote asset. That record serves the reference, but the
  // card keeps its own identity so a later delete still targets the asset the user sees.
  const merge=list=>list.map(asset=>{const record=records.get(asset.id);return record?.external_asset_id===asset.external_asset_id?record:asset})
  if(records.size){setAssets(merge);setSelected(merge)}
  return items.map(item=>records.has(item.remote.id)?cupsyLibraryItem(records.get(item.remote.id)):item)
 }
 return {assets,total,counts,offset,setOffset,loading,busy,sourceReady,selected,setSelected,queryError,pollError,error,setError,notice,run,toggle,selectAll,upload,remove,filterChanged,remote,waiting,prepare,ready,refresh:()=>{setError('');reload(true)}}
}
