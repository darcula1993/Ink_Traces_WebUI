import {localDate} from '../../lib/localDate'
import {uploadBatch,uploadSummary} from './uploadBatch'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import axios from 'axios'
import LibraryShell from './LibraryShell'
import LibraryGrid from './LibraryGrid'
import LibraryMore from './LibraryMore'
import {libraryPreviewAsset,canEditLibraryImage} from './libraryPreview'
import LibraryThumbnail from './LibraryThumbnail'
import LibraryOrganization from './LibraryOrganization'
import LibraryPopover from './LibraryPopover'
import MediaFolderTree,{folderIcon,ROOT_TREE_KEY} from './MediaFolderTree'
import FolderSelect from './FolderSelect'
import MoveToFolderDialog from './MoveToFolderDialog'
import CharacterLibrary from './CharacterLibrary'
import AddMediaToCharacterDialog from './AddMediaToCharacterDialog'
import SetCharacterVoiceDialog from './SetCharacterVoiceDialog'
import MediaPreview from '../canvas/MediaPreview'
import {withPreviewPages} from '../canvas/previewPages'
import Select from '../ui/Select'
import useSlidingIndicator from '../ui/slidingIndicator.js'
import BottomSheet from '../ui/BottomSheet'
import MobileHeaderSlot,{MOBILE_HEADER_SLOT_EVENT,MOBILE_HEADER_SLOT_ID} from '../mobile/MobileHeaderSlot.jsx'
import useViewportMode from '../../lib/useViewportMode'
import {listMedia,listMediaFolders,selectMediaIds,lookupMedia,uploadMedia,moveMedia,mediaDownloadUrl,listMediaGroups,getMediaGroup,updateMediaGroup} from '../../lib/libraryApi'
import {notifyLibraryChanged} from '../../lib/librarySync'
import {downloadAsset} from '../../lib/canvasAssetVersions'
import {folderCount,mediaItem,originLabel,placeFilters,placeTitle,folderChildren,uploadFolderOptions,uploadTargetFor,GENERATED,CHARACTERS,isGeneratedFolder,isCharacterFolder,isInCharacterFolder,CHARACTER_DUPLICATE_MOVE_DISABLED_TITLE,canMoveDuplicates,characterDeleteWorkflowIds,libraryErrorText,transferLabel,transferMode,MEDIA_SORT_OPTIONS,MOBILE_MEDIA_SORT_OPTIONS,LIBRARY_MEDIA_DRAG,formatMediaSpec,formatFileSize,validateDragDrop,formatDragDropNotice} from './mediaLibrary'
import {Download,Trash2,Upload,LayoutGrid,ExternalLink,FolderInput,ChevronLeft,ChevronDown,Folder,X,Lock,SlidersHorizontal,UserPlus,Search} from 'lucide-react'
import {LibraryEmptyArt,MediaUnavailableArt} from '../art/CanvasLibraryArt'
function MobileLibraryEmpty({filtered,history,character,all,busy,onReset,onUpload,onAll}){
 const title=filtered?'没有匹配的素材':history?'还没有生成结果':character?'还没有角色卡素材':all?'素材库还是空的':'这个文件夹还是空的'
 const hint=filtered?'换个关键词，或清除筛选条件再试。':history?'在创作或画布中生成的结果会自动保存在这里。':character?'在角色卡中添加图片或声音后，就能在这里找到。':'上传图片、视频或音频，在创作和画布中随时引用。'
 const canUpload=!filtered&&!history&&!character
 return <div className="ul-empty-center ila-empty-block ul-mobile-empty" role="status">
  <LibraryEmptyArt kind={filtered?'search':history?'generated':'folder'}/>
  <strong>{title}</strong>
  <p>{hint}</p>
  <button type="button" className="btn btn-secondary" disabled={busy} onClick={filtered?onReset:canUpload?onUpload:onAll}>
   {canUpload&&<Upload size={16} aria-hidden="true"/>}{filtered?'清除筛选':canUpload?'上传素材':'查看全部素材'}
  </button>
 </div>
}

function useLibraryHeaderSlotReady(active){
 const [ready,setReady]=useState(()=>Boolean(active&&typeof document!=='undefined'&&document.getElementById(MOBILE_HEADER_SLOT_ID)))
 useEffect(()=>{
  if(!active||typeof document==='undefined'){setReady(false);return undefined}
  const sync=()=>setReady(Boolean(document.getElementById(MOBILE_HEADER_SLOT_ID)))
  sync()
  window.addEventListener(MOBILE_HEADER_SLOT_EVENT,sync)
  return()=>window.removeEventListener(MOBILE_HEADER_SLOT_EVENT,sync)
 },[active])
 return ready
}
const ImageAssetEditor=React.lazy(()=>import('../image-editor/ImageAssetEditor'))
const kinds={all:'全部',image:'图片',video:'视频',audio:'音频'}
const LIMIT=40
const CHARACTER_MOVE_DISABLED_TITLE='角色卡文件夹中的素材由角色卡管理，请在角色卡界面移除后自动回到根目录'
const mediaQueryParams=({folder_id,include_subfolders,kind,q,sort,project_id,workflow_id,finalized_only}={})=>({
 ...(folder_id?{folder_id}:{}),
 ...(folder_id&&include_subfolders?{include_subfolders:1}:{}),
 ...(kind&&kind!=='all'?{kind}:{}),
 ...(q?{q}:{}),
 ...(sort&&sort!=='newest'?{sort}:{}),
 ...(project_id?{project_id}:{}),
 ...(workflow_id?{workflow_id}:{}),
 ...(finalized_only?{finalized_only:1}:{}),
})
const queryMedia=(filters,{page=1,limit=LIMIT}={},signal)=>axios.get('/api/canvas/media',{params:{...mediaQueryParams(filters),page,limit},signal}).then(r=>r.data)
const queryMediaIds=(filters,signal)=>axios.get('/api/canvas/media/ids',{params:mediaQueryParams(filters),signal}).then(r=>r.data)
function provenanceTooltip(prov){
 if(!prov||typeof prov!=='object')return ''
 const lines=[]
 if(prov.node_title)lines.push(`原节点：${prov.node_title}`)
 const place=[prov.project_title,prov.workflow_title].filter(Boolean).join(' / ')
 if(place)lines.push(`所属：${place}`)
 if(prov.model_label)lines.push(`模型：${prov.model_label}`)
 if(prov.finalized)lines.push('状态：已定稿')
 if(prov.prompt_preview)lines.push(`提示词：${prov.prompt_preview}`)
 return lines.join('\n')
}
// LIBRARY-GLOBAL-20261116 S4a: one global library for every project. Folders only (no tags, no project
// scope, no separate “生成历史” source): the locked system folder “生成历史/图片|视频|音频” holds results.
// initialSource: 'generated' opens “生成历史”, 'characters' the character cards (browse only), else 全部素材.
// projectId is accepted for compatibility and no longer filters anything.
// initialFolderId ('root' | folder id) opens that folder; focusMediaIds highlights and scrolls to those items
// (“在素材库中显示” from the task center, S4b).
export default function UnifiedAssetLibrary({browseOnly=false,canAddToCanvas=false,allowedKinds=['image','video','audio'],initialKind='all',selectionLimit=100,onApply,onClose,onRemote,initialSource='local',validateSelection,onBeforeDelete,onDeleted,title=null,applyLabel=null,initialFolderId=null,focusMediaIds=null,embedded=false,onUseAsReference=null}){
 const slideKinds=useSlidingIndicator()
 const {isMobile,isTablet}=useViewportMode()
 const [folderSheetOpen,setFolderSheetOpen]=useState(false)
 const [mobileSearchOpen,setMobileSearchOpen]=useState(false)
 const [startSelecting,setStartSelecting]=useState(false)
 const folderChipsRef=useRef(null)
 const mobileSearchInputRef=useRef(null)
 const [view,setView]=useState(()=>initialSource==='characters'&&browseOnly?'characters':'media'),[place,setPlace]=useState(()=>initialFolderId||(initialSource==='generated'?'@generated':'all'))
 const [kind,setKind]=useState(initialKind),[sort,setSort]=useState('newest'),[query,setQuery]=useState(''),[listingParams,setListingParams]=useState({page:1,q:''}),[result,setResult]=useState({items:[],total:0}),[folders,setFolders]=useState([]),[foldersReady,setFoldersReady]=useState(false),[counts,setCounts]=useState({})
 const [historyProjectId,setHistoryProjectId]=useState(''),[historyWorkflowId,setHistoryWorkflowId]=useState(''),[finalizedOnly,setFinalizedOnly]=useState(false),[historyFilterOptions,setHistoryFilterOptions]=useState({projects:[],workflows:[]})
 const [groups,setGroups]=useState(null),[groupId,setGroupId]=useState(null),[groupDetail,setGroupDetail]=useState(null)
 const [selected,setSelected]=useState([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[queryError,setQueryError]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0)
 const [action,setAction]=useState(null),[moving,setMoving]=useState(null),[editing,setEditing]=useState(null),[preview,setPreview]=useState(null),[uploadOptions,setUploadOptions]=useState(false),[uploadChoice,setUploadChoice]=useState(null),[picker,setPicker]=useState(null),[charactersBusy,setCharactersBusy]=useState(false),[expanded,setExpanded]=useState(()=>new Set()),[duplicates,setDuplicates]=useState(null),[dropTarget,setDropTarget]=useState(null),[dragHint,setDragHint]=useState(''),[characterTarget,setCharacterTarget]=useState(null),[voiceTarget,setVoiceTarget]=useState(null),[filterSheetOpen,setFilterSheetOpen]=useState(false)
 const focus=useRef(new Set(focusMediaIds||[])),allNotice=useRef(''),scrollRef=useRef(null),uploadTrigger=useRef(null),uploadMenuTrigger=useRef(null),fileRef=useRef(null),alive=useRef(true),lock=useRef(false),restoreEdit=useRef(null),draggingRef=useRef(null),dropTargetRef=useRef(null),lastForbiddenDropRef=useRef(null)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const message=e=>libraryErrorText(e)
 const currentFolder=folders.find(f=>f.id===place)
 const isGeneratedView=view==='media'&&isGeneratedFolder(currentFolder)
 const hasHistoryFilter=Boolean(isGeneratedView&&(historyProjectId||historyWorkflowId||finalizedOnly))
 // Folders and the navigation totals (全部素材 / 根目录) follow every mutation.
 useEffect(()=>{let active=true;Promise.all([listMediaFolders(),listMedia({},{limit:1}),listMedia({folder_id:'root'},{limit:1})]).then(([list,all,root])=>{if(!active)return;setFolders(list);setCounts({all:all.total,root:root.total});setFoldersReady(true);const generated=list.find(f=>f.system_key===GENERATED),characters=list.find(f=>f.system_key===CHARACTERS);const initialExpanded=[ROOT_TREE_KEY,generated?.id,characters?.id].filter(Boolean);setExpanded(v=>v.size?v:new Set(initialExpanded));setPlace(current=>current==='@generated'?generated?.id||'all':current!=='all'&&current!=='root'&&!list.some(f=>f.id===current)?'all':current)}).catch(e=>{if(active){setError(message(e));setFoldersReady(true)}});return()=>{active=false}},[revision])
 // Read-only filter options for 生成历史 (projects / workflows); cleared when leaving 生成历史.
 useEffect(()=>{
  if(!foldersReady)return
  if(!isGeneratedView){
   if(historyProjectId||historyWorkflowId||finalizedOnly){setHistoryProjectId('');setHistoryWorkflowId('');setFinalizedOnly(false)}
   return
  }
  const controller=new AbortController()
  axios.get('/api/canvas/media/history-filters',{signal:controller.signal}).then(res=>{
   if(!controller.signal.aborted&&res?.data?.success){
    setHistoryFilterOptions({projects:res.data.projects||[],workflows:res.data.workflows||[]})
   }
  }).catch(()=>{/* read-only dropdown options fail open */})
  return()=>controller.abort()
 },[foldersReady,isGeneratedView,revision])
 const {page,q:debouncedQuery}=listingParams
 const setPage=value=>setListingParams(current=>({...current,page:typeof value==='function'?value(current.page):value}))
 // Commit the search term and first page together; pending input never fetches the old term.
 useEffect(()=>{if(query===debouncedQuery)return;const timer=setTimeout(()=>setListingParams({page:1,q:query}),250);return()=>clearTimeout(timer)},[query,debouncedQuery])
 const filters=()=>({...placeFilters(folders,place),kind,q:query,sort,...(isGeneratedView?{project_id:historyProjectId||undefined,workflow_id:historyWorkflowId||undefined,finalized_only:finalizedOnly}:{})})
 const listing=view==='media'&&foldersReady&&place!=='@generated'
 useEffect(()=>{if(!listing){if(view!=='media')setLoading(false);return}if(query!==debouncedQuery){setLoading(true);return}const controller=new AbortController();setLoading(true);setQueryError('');queryMedia({...filters(),q:debouncedQuery},{page,limit:LIMIT},controller.signal).then(data=>{if(!controller.signal.aborted)setResult(data)}).catch(e=>{if(!controller.signal.aborted)setQueryError(message(e))}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});return()=>controller.abort()},[listing,place,kind,sort,query,debouncedQuery,page,revision,isGeneratedView,historyProjectId,historyWorkflowId,finalizedOnly])
 useEffect(()=>{if(view!=='groups')return;let active=true;setLoading(true);setQueryError('');(groupId?getMediaGroup(groupId).then(d=>{if(active)setGroupDetail(d)}):listMediaGroups().then(g=>{if(active)setGroups(g)})).catch(e=>{if(active)setQueryError(message(e))}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[view,groupId,revision])
 // The upload target follows the current place unless the user picked another folder in 上传设置 for this place;
 // derived (not set by an effect) so an upload right after changing folders never uses the previous target (S7).
 const uploadTarget=uploadChoice?.place===place?uploadChoice.value:uploadTargetFor(folders,place),setUploadTarget=value=>setUploadChoice({place,value})
 const focusPending=useRef(!!focusMediaIds?.length)
 useEffect(()=>{if(loading||!focusPending.current||view!=='media'||place==='@generated')return;const take=focusPending.current==='focus';focusPending.current=false;const card=scrollRef.current?.querySelector('.ul-item.is-focus');if(card){card.scrollIntoView({block:'center'});if(take)card.querySelector('.ul-card')?.focus({preventScroll:true})}else setNotice('要显示的素材不在当前页（可能已被删除或移动），可翻页或搜索名称查找')},[loading,result])
 // LIBRARY-GLOBAL S7: after 保存为新素材 the list reloads and the item's “更多操作” trigger is re-created; once the reload
 // has finished, return focus to the edited item's trigger (Escape keeps the editor's own focus return).
 useEffect(()=>{const pending=restoreEdit.current;if(!pending||editing)return;if(loading){pending.reload=false;return}if(pending.reload)return;restoreEdit.current=null;const active=document.activeElement;if(active&&active!==document.body&&active.isConnected&&!active.classList.contains('ul-library'))return;scrollRef.current?.querySelector(`[data-library-edit="${CSS.escape(pending.key)}"]`)?.focus({preventScroll:true})},[editing,loading,result,groupDetail])
 function refresh(){setRevision(v=>v+1)}
 function close(){if(!lock.current)onClose()}
 async function run(operation){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await operation()}catch(e){if(alive.current)setError(message(e))}finally{lock.current=false;if(alive.current)setBusy(false)}}
 function goPlace(value){setNotice('');setDuplicates(null);setView('media');setGroupId(null);setPlace(value);setPage(1)}
 function goGroups(id=null){setNotice('');setView('groups');setGroupId(id);setGroupDetail(null)}
 // S10 D2: the “已全选当前筛选 N 项” notice describes one filter; it goes when the selection is cleared or the filter changes.
 function dropAllNotice(){if(allNotice.current){const text=allNotice.current;allNotice.current='';setNotice(n=>n===text?'':n)}}
 function clearSelection(){setSelected([]);dropAllNotice()}
 function filter(setter,value){setter(value);if(setter!==setQuery)setPage(1);dropAllNotice()}
 const allowed=item=>allowedKinds.includes(item.asset.kind)
 function check(merged){if(!browseOnly&&merged.length>selectionLimit)throw new Error(`最多选择 ${selectionLimit} 个素材`);if(!browseOnly&&merged.some(i=>!allowed(i)))throw new Error('当前节点不支持所选媒体类型');const issue=browseOnly?null:validateSelection?.(merged);if(issue)throw new Error(issue)}
 function selectItems(items,replace=false){const merged=[...new Map([...(replace?[]:selected),...items].map(i=>[i.key,i])).values()];check(merged);setSelected(merged)}
 function toggle(item){setError('');if(selected.some(i=>i.key===item.key))setSelected(v=>v.filter(i=>i.key!==item.key));else try{selectItems([item])}catch(e){setError(message(e))}}
 // Server-side selection of the whole current filter, including pages not loaded yet.
 function selectAll(){run(async()=>{const {ids}=await queryMediaIds(filters()),found=(await lookupMedia(ids)).filter(i=>i.status==='ok').map(i=>mediaItem(i.media));if(!alive.current)return;const usable=browseOnly?found:found.filter(allowed);selectItems(usable,true);const text=`已全选当前筛选的 ${usable.length} 项${usable.length<found.length?`（跳过 ${found.length-usable.length} 项当前节点不支持的类型）`:''}`;allNotice.current=text;setNotice(text)})}
 function deleted(outcome){const gone=new Set([...(outcome.deleted_ids||[]),...(outcome.missing||[])]);setSelected(current=>current.filter(i=>!gone.has(i.key)));onDeleted?.(outcome);notifyLibraryChanged({source:'delete'});refresh()}
 function dismissDuplicates(){setDuplicates(null);requestAnimationFrame(()=>{const target=uploadTrigger.current?.isConnected&&!uploadTrigger.current.disabled?uploadTrigger.current:scrollRef.current?.closest('.ul-library')?.querySelector('.ul-tools input, .ul-tools button:not(:disabled), .ul-library');target?.focus({preventScroll:true})})}
 async function upload(files){await run(async()=>{const folderId=uploadTarget||null,uploaded=[],found=[];let duplicates=0;const outcome=await uploadBatch(files,async file=>{const r=await uploadMedia(file,{folderId});if(r.deduplicated)duplicates++;uploaded.push(r.media);if(r.deduplicated)found.push(r.media)});if(!alive.current)return
  // User decision 2026-11-17: an upload whose content is already in the library elsewhere names that folder and
  // offers 「定位」 / 「移到当前文件夹」; it is never moved automatically.
  const elsewhere=[...new Map(found.filter(m=>(m.folder_id||null)!==folderId).map(m=>[m.id,m])).values()]
  const summary=`${uploadSummary(outcome)}${duplicates?`；${duplicates} 项内容已在库中，未重复保存`:''}`
  // UI-W1-LIBRARY (I-04): the uploads are selected (and highlighted) right away, ready for the next batch action.
  if(browseOnly){setUploadOptions(false);const fresh=[...new Map(uploaded.map(mediaItem).map(i=>[i.key,i])).values()];if(uploaded.length){setQuery('');setKind('all');goPlace(folderId||'root');focus.current=new Set(fresh.map(i=>i.media_id));setSelected(current=>[...new Map([...current,...fresh].map(i=>[i.key,i])).values()])}setNotice(`${summary}${fresh.length?`；已自动选中 ${fresh.length} 项`:''}`);setDuplicates(elsewhere.length?{items:elsewhere,target:folderId}:null);notifyLibraryChanged({source:'upload'});refresh();if(outcome.error)throw outcome.error;return}
  // Reference picker: keep the current view and select only the uploads that fit this node.
  const accepted=[],rejected=[];for(const item of uploaded.map(mediaItem)){try{check([...new Map([...selected,...accepted,item].map(i=>[i.key,i])).values()]);accepted.push(item)}catch(e){rejected.push(`${item.asset.name}：${message(e)}`)}}
  if(accepted.length)setSelected(current=>[...new Map([...current,...accepted].map(i=>[i.key,i])).values()])
  setUploadOptions(false);setDuplicates(elsewhere.length?{items:elsewhere,target:folderId}:null);setNotice(`${summary}${accepted.length?`；已自动选中 ${accepted.length} 项`:''}`);notifyLibraryChanged({source:'upload'});refresh()
  if(rejected.length&&!outcome.error)throw new Error(`已上传但未选中：${rejected.join('；')}`)
  if(outcome.error)throw outcome.error})}
 async function saveEdited(file){const key=editing.id,r=await uploadMedia(file,{folderId:uploadTargetFor(folders,editing.folder_id)||null,origin:'save_as'});if(alive.current){restoreEdit.current={key,reload:true};setNotice(r.deduplicated?'编辑后的图片与库中已有素材相同，未重复保存。':'已另存编辑后的图片，原图与画布保持不变。');refresh()}}
 function locateDuplicates(){const {items}=duplicates,folder=items[0].folder_id||'root',ids=items.filter(m=>(m.folder_id||'root')===folder).map(m=>m.id);focus.current=new Set(ids);focusPending.current='focus';setQuery('');setKind('all');goPlace(folder);refresh()}
 function moveDuplicates(){const {items,target}=duplicates;if(!canMoveDuplicates(folders,items)){setError(CHARACTER_DUPLICATE_MOVE_DISABLED_TITLE);return}run(async()=>{const ids=items.map(m=>m.id),moved=await moveMedia(ids,target);if(!alive.current)return;const copied=moved.filter(m=>!ids.includes(m.id)).length;setDuplicates(null);focus.current=new Set(moved.map(m=>m.id));setSelected(current=>current.map(i=>{const m=moved.find(x=>x.id===i.key);return m?mediaItem(m):i}));setNotice(copied?`已把 ${moved.length} 项放到「${placeTitle(folders,target||'root')}」（其中 ${copied} 项生成结果为复制，原结果留在生成历史）`:`已把 ${moved.length} 项移到「${placeTitle(folders,target||'root')}」`);refresh()})}
 async function removeFromGroup(ids){await run(async()=>{await updateMediaGroup(groupId,{remove:ids});if(alive.current){setNotice(`已从素材组移除 ${ids.length} 项`);refresh()}})}
 const folderTitle=id=>id?folders.find(f=>f.id===id)?.title||'文件夹':'根目录'
 const characterView=view==='characters'&&browseOnly
 const selectedKeys=new Set(selected.map(i=>i.key)),context=action||moving||editing||preview||picker||characterTarget||voiceTarget
 // UI-W1-LIBRARY (I-13): the reference picker (onApply, not browseOnly) only picks — no delete / move / group / rename /
 // 加入角色卡, no folder management and no drag-to-folder moves; it keeps 上传, 预览, 编辑（另存）, 查看引用位置 and the
 // non-destructive 下载 (the image tool's library is a picker and downloads from it).
 const manage=browseOnly
 const childFolders=view==='media'&&!query&&kind==='all'&&(place==='root'||currentFolder&&!currentFolder.system_key)?(folderChildren(folders).get(place==='root'?'':place)||[]).filter(f=>!f.system_key):[]
 const projectFilterOptions=useMemo(()=>[{value:'',label:'所有项目'},...(historyFilterOptions.projects||[]).map(p=>({value:p.id,label:p.title}))],[historyFilterOptions.projects])
 const workflowFilterOptions=useMemo(()=>{
  const list=historyProjectId?(historyFilterOptions.workflows||[]).filter(w=>w.project_id===historyProjectId):(historyFilterOptions.workflows||[])
  const projById=new Map((historyFilterOptions.projects||[]).map(p=>[p.id,p.title]))
  return [{value:'',label:'所有画布'},...list.map(w=>({value:w.id,label:historyProjectId?w.title:`${projById.get(w.project_id)||''}${projById.get(w.project_id)?' / ':''}${w.title}`}))]
 },[historyFilterOptions.workflows,historyFilterOptions.projects,historyProjectId])
 const resetHistoryFilters=()=>{setHistoryProjectId('');setHistoryWorkflowId('');setFinalizedOnly(false);setPage(1);dropAllNotice()}
 const showFolderColumn=place==='all'||currentFolder?.system_key===GENERATED||currentFolder?.system_key===CHARACTERS
 const groupItems=groupDetail?.items||[],okGroupItems=groupItems.filter(i=>i.status==='ok').map(i=>mediaItem(i.media)),deadGroupItems=groupItems.filter(i=>i.status!=='ok')
 const pageMediaItems=result.items.map(mediaItem)
 const openItemPreview=item=>{const source=view==='groups'?okGroupItems:pageMediaItems;setPreview(withPreviewPages(libraryPreviewAsset(item),source.map(libraryPreviewAsset)))}
 const heading=view==='groups'?(groupId?groupDetail?.group?.title||'素材组':'素材组'):placeTitle(folders,place==='@generated'?'all':place)
 const openAction=value=>{setUploadOptions(false);setAction(value)}
 const updateDropTarget=next=>{dropTargetRef.current=next;setDropTarget(next)}
 function handleItemDragStart(event,item){
  const dragItems=selectedKeys.has(item.key)&&selected.length>1?selected:[item]
  const assets=dragItems.map(entry=>entry.asset)
  draggingRef.current=assets
  lastForbiddenDropRef.current=null
  try{event.dataTransfer.setData(LIBRARY_MEDIA_DRAG,JSON.stringify({ids:assets.map(a=>a.id)}));event.dataTransfer.effectAllowed='copyMove'}catch{/* synthetic drag */}
 }
 function handleItemDragEnd(){
  const forbiddenMsg=dropTargetRef.current?.forbidden
   ?dropTargetRef.current.message
   :(lastForbiddenDropRef.current&&Date.now()-lastForbiddenDropRef.current.at<350?lastForbiddenDropRef.current.message:'')
  if(forbiddenMsg)setError(forbiddenMsg)
  lastForbiddenDropRef.current=null
  draggingRef.current=null
  updateDropTarget(null)
  setDragHint('')
 }
 function draggedAssetsFrom(event){
  if(draggingRef.current?.length)return draggingRef.current
  try{
   const raw=event.dataTransfer?.getData?.(LIBRARY_MEDIA_DRAG)
   if(!raw)return []
   const parsed=JSON.parse(raw),ids=Array.isArray(parsed?.ids)?parsed.ids:[]
   const map=new Map([...pageMediaItems,...selected,...okGroupItems].map(entry=>[entry.media_id,entry.asset]))
   return ids.map(id=>map.get(id)).filter(Boolean)
  }catch{return []}
 }
 function isInternalDrag(event){
  if(draggingRef.current?.length)return true
  return [...(event.dataTransfer?.types||[])].includes(LIBRARY_MEDIA_DRAG)
 }
 function handleFolderDragOver(event,targetFolder){
  if(busy||!isInternalDrag(event))return
  event.preventDefault()
  const id=targetFolder?targetFolder.id:'root'
  if(targetFolder?.system_key){
   event.dataTransfer.dropEffect='none'
   const charTarget=isCharacterFolder(targetFolder)
   const errMsg=charTarget?'角色卡文件夹由角色卡自动管理，请在角色卡界面添加素材':'生成历史只接收新生成的结果，上传素材不可移入生成历史'
   lastForbiddenDropRef.current={at:Date.now(),message:errMsg}
   if(dropTargetRef.current?.id!==id||!dropTargetRef.current?.forbidden||dropTargetRef.current?.message!==errMsg)updateDropTarget({id,forbidden:true,message:errMsg})
   setDragHint(charTarget?'不可移入角色卡文件夹（请在角色卡界面添加素材）':'不可移入生成历史（仅接收新生成的结果）')
   return
  }
  const assets=draggingRef.current||[]
  if(assets.some(a=>isInCharacterFolder(folders,a))){
   event.dataTransfer.dropEffect='none'
   const errMsg=CHARACTER_MOVE_DISABLED_TITLE
   lastForbiddenDropRef.current={at:Date.now(),message:errMsg}
   if(dropTargetRef.current?.id!==id||!dropTargetRef.current?.forbidden||dropTargetRef.current?.message!==errMsg)updateDropTarget({id,forbidden:true,message:errMsg})
   setDragHint('角色卡文件夹中的素材请在角色卡界面移除')
   return
  }
  lastForbiddenDropRef.current=null
  const mode=assets.length?transferMode(folders,assets):'move'
  event.dataTransfer.dropEffect=mode==='copy'?'copy':'move'
  if(dropTargetRef.current?.id!==id||dropTargetRef.current?.forbidden)updateDropTarget({id,forbidden:false})
  setDragHint(mode==='copy'?`松开以复制到「${targetFolder?targetFolder.title:'根目录'}」（生成历史原项保留）`:`松开以移动到「${targetFolder?targetFolder.title:'根目录'}」`)
 }
 function handleFolderDragLeave(event,targetFolder){
  const id=targetFolder?targetFolder.id:'root'
  if(event.currentTarget.contains(event.relatedTarget))return
  if(dropTargetRef.current?.id===id){updateDropTarget(null);setDragHint('')}
 }
 function handleFolderDrop(event,targetFolder){
  if(!isInternalDrag(event))return
  event.preventDefault()
  event.stopPropagation()
  const assets=draggedAssetsFrom(event)
  draggingRef.current=null
  lastForbiddenDropRef.current=null
  updateDropTarget(null)
  setDragHint('')
  const plan=validateDragDrop(folders,assets,targetFolder)
  if(!plan.allowed){setError(plan.message);return}
  if(plan.noop){setNotice(plan.message);return}
  run(async()=>{
   const ids=plan.items.map(a=>a.id)
   const moved=await moveMedia(ids,plan.targetId)
   if(!alive.current)return
   setSelected(current=>current.map(entry=>{const next=moved.find(m=>m.id===entry.key);return next?mediaItem(next):entry}))
   setNotice(formatDragDropNotice(plan,moved))
   notifyLibraryChanged({source:'drag_move'})
   refresh()
  })
 }
 const useItemAsReference=asset=>{if(!onUseAsReference||!asset)return;const mediaKind=asset.kind==='video'||asset.kind==='audio'?asset.kind:'image';onUseAsReference({kind:mediaKind,url:asset.url,mediaId:asset.id||null,name:asset.name||'素材'})}
 const selectedHasCharacterItem=selected.some(i=>isInCharacterFolder(folders,i.asset)),selectedImageCount=selected.filter(i=>i.asset?.kind==='image').length
 const itemTools=item=>{const inCharFolder=isInCharacterFolder(folders,item.asset);return <><button disabled={busy} onClick={()=>openItemPreview(item)}>预览</button>{onUseAsReference&&['image','video','audio'].includes(item.asset.kind)&&<button aria-label={`用作参考去创作 ${item.asset.name}`} disabled={busy} onClick={()=>useItemAsReference(item.asset)}>用作参考去创作</button>}{item.asset.kind==='image'&&<button disabled={busy||!canEditLibraryImage(item.asset)} title={canEditLibraryImage(item.asset)?'编辑图片（另存为新素材）':'此格式暂不支持浏览器编辑，请下载原图后转换格式'} aria-label={`编辑图片 ${item.asset.name}`} onClick={()=>setEditing(item.asset)}>编辑</button>}<button aria-label={`查看引用位置 ${item.asset.name}`} disabled={busy} onClick={()=>openAction({kind:'references',item:item.asset})}>查看引用位置</button>{manage&&<>{item.asset.kind==='image'&&<button aria-label={`加入角色卡 ${item.asset.name}`} title="把这张图片加入角色卡（根目录/普通文件夹的素材移入角色卡文件夹，生成历史或其他角色卡的素材复制一份）" disabled={busy} onClick={()=>setCharacterTarget([item.asset])}>加入角色卡…</button>}{item.asset.kind==='audio'&&<button aria-label={`设为角色声音 ${item.asset.name}`} title="把这段音频设为角色卡的参考声音（根目录/普通文件夹的素材移入角色卡文件夹，生成历史或其他角色卡的素材复制一份；原声音移回根目录）" disabled={busy} onClick={()=>setVoiceTarget(item.asset)}>设为角色声音…</button>}<button aria-label={`重命名 ${item.asset.name}`} disabled={busy} onClick={()=>openAction({kind:'renameMedia',item:item.asset})}>重命名</button><button aria-label={`${transferLabel(folders,[item.asset])} ${item.asset.name}`} title={inCharFolder?CHARACTER_MOVE_DISABLED_TITLE:undefined} disabled={busy||inCharFolder} onClick={()=>setMoving([item.asset])}>{transferLabel(folders,[item.asset])}</button></>}<button aria-label={`下载 ${item.asset.name}`} disabled={busy} onClick={()=>run(()=>downloadAsset({...item.asset,url:mediaDownloadUrl(item.media_id)}))}>下载</button>{manage&&<>{view==='groups'&&groupId&&<button aria-label={`从素材组移除 ${item.asset.name}`} disabled={busy} onClick={()=>removeFromGroup([item.media_id])}>从素材组移除</button>}<button className="is-danger" aria-label={`删除素材 ${item.asset.name}`} disabled={busy} onClick={()=>openAction({kind:'remove',items:[item]})}>删除</button></>}</>}
 const provenanceBadges=item=>{
  if(!isGeneratedView)return null
  const prov=item.asset.source_provenance
  if(!prov)return null
  const metaLine=[prov.node_title,prov.model_label].filter(Boolean).join(' · ')
  if(!metaLine&&!prov.prompt_preview&&!prov.finalized)return null
  const tip=provenanceTooltip(prov)
  return <span className="ul-provenance" data-testid="media-provenance" title={tip}>
   {(prov.finalized||metaLine)&&<span className="ul-provenance-row">{prov.finalized&&<em className="ul-provenance-finalized">定稿</em>}{metaLine&&<span className="ul-provenance-meta">{metaLine}</span>}</span>}
   {prov.prompt_preview&&<span className="ul-provenance-prompt">{prov.prompt_preview}</span>}
  </span>
 }
 const metadata=item=>{const sizeText=formatFileSize(item.asset.size_bytes),specText=formatMediaSpec(item.asset);const info=[originLabel(item.asset.origin),showFolderColumn||view==='groups'?folderTitle(item.asset.folder_id):null,sizeText||null,localDate(item.created_at||item.asset.created_at)].filter(Boolean).join(' · ');const provTip=provenanceTooltip(item.asset.source_provenance);const fullTitle=[[specText,info].filter(Boolean).join(' · '),provTip].filter(Boolean).join('\n');return <small className="ul-info" title={fullTitle}>{info}</small>}
 const hideMobileBrowseFooter=isMobile&&!characterView&&browseOnly&&selected.length===0
 const showMobileBatchBar=isMobile&&!characterView&&browseOnly&&selected.length>0
 const sortOptions=isMobile||isTablet?MOBILE_MEDIA_SORT_OPTIONS:MEDIA_SORT_OPTIONS
 // Q2 (12-03): the tree's “角色卡” system folder is the one entry of the character cards view (browse mode only).
 const openCharacters=()=>{setFolderSheetOpen(false);setView('characters');setSelected([])}
 const treeExtras={manage,onCharacters:browseOnly?openCharacters:null,charactersActive:characterView,dropTarget,...(manage?{onFolderDragOver:handleFolderDragOver,onFolderDragLeave:handleFolderDragLeave,onFolderDrop:handleFolderDrop}:{})}
 // UI-W1-LIBRARY (I-04): 「上传素材」 opens the system file picker at once and uploads into the current folder (根目录 for
 // 全部素材 and the system folders); the small arrow beside it is the secondary 上传设置 entry (other folder / 当场新建).
 const pickFiles=()=>{if(!busy)fileRef.current?.click()}
 const uploadPlace=placeTitle(folders,uploadTarget||'root')
 const uploadControl=<span className="ul-popover-anchor ul-upload-anchor ul-upload-split"><button ref={uploadTrigger} className="ul-upload-main" disabled={busy} title={`上传到「${uploadPlace}」（右侧箭头可换位置）`} onClick={pickFiles}><Upload size={15}/>上传素材</button><button ref={uploadMenuTrigger} className="ul-upload-more" aria-label="选择上传位置" title={`选择上传位置（当前：${uploadPlace}）`} disabled={busy} aria-haspopup={isMobile?'dialog':'true'} aria-expanded={uploadOptions} onClick={()=>setUploadOptions(!uploadOptions)}><ChevronDown size={14} aria-hidden="true"/></button>{!isMobile&&uploadOptions&&<LibraryPopover label="上传设置" trigger={uploadMenuTrigger} onClose={()=>setUploadOptions(false)}><FolderSelect label="上传到" folders={folders} options={uploadFolderOptions(folders)} value={uploadTarget} onChange={setUploadTarget} onCreated={()=>refresh()} disabled={busy}/><button disabled={busy} onClick={()=>fileRef.current.click()}>选择本地文件</button><small>上传的素材属于全局素材库，所有项目可见；上传成功的素材会自动选中。</small></LibraryPopover>}</span>
 // mobile #21: on phones 媒体类型 and 排序 move into one 「筛选」 sheet next to the search box (no native select).
 const filterActive=kind!=='all'||sort!=='newest'||(isMobile&&hasHistoryFilter)
 const filterSummary=[kind!=='all'?kinds[kind]:'',sort!=='newest'?MOBILE_MEDIA_SORT_OPTIONS.find(o=>o.value===sort)?.label:''].filter(Boolean).join(' · ')
 // MOB-M1-SHELL-20261203 + MOBILE-APP-V3 (scheme A 「素材」 page, phone): three segments + single chip row with
 // folder-tree trigger on the left; search / filter / upload mount into the single `.app-header` via MobileHeaderSlot.
 const embeddedPhone=embedded&&isMobile
 const headerSlotReady=useLibraryHeaderSlotReady(embeddedPhone)
 const slottedPhone=Boolean(embeddedPhone&&headerSlotReady)
 const mobileAlbum=Boolean(embeddedPhone&&browseOnly)
 const selecting=mobileAlbum&&(startSelecting||selected.length>0)
 const searchVisible=mobileSearchOpen||Boolean(query.trim())
 const closeSearch=()=>{filter(setQuery,'');setMobileSearchOpen(false)}
 const hasMediaFilter=Boolean(query.trim()||kind!=='all'||hasHistoryFilter)
 const resetMediaFilter=()=>{closeSearch();setKind('all');resetHistoryFilters()}
 const albumTransfer=mobileAlbum&&selected.length?transferMode(folders,selected.map(i=>i.asset)):'move'
 useEffect(()=>{if(!mobileAlbum||view!=='media'||selected.length)setStartSelecting(false)},[mobileAlbum,view,selected.length])
 useEffect(()=>{if(!embeddedPhone||view!=='media')setMobileSearchOpen(false)},[embeddedPhone,view])
 useEffect(()=>{if(!mobileSearchOpen)return undefined;const raf=window.requestAnimationFrame(()=>mobileSearchInputRef.current?.focus({preventScroll:true}));return()=>window.cancelAnimationFrame(raf)},[mobileSearchOpen])
 const generatedRoot=folders.find(f=>f.system_key===GENERATED)
 const historyActive=view==='media'&&(place==='@generated'||isGeneratedFolder(currentFolder))
 const segment=characterView?'characters':historyActive?'history':'all'
 useEffect(()=>{
  const row=folderChipsRef.current
  const active=row?.querySelector('.is-current')
  if(!active)return
  const left=row.firstElementChild.getBoundingClientRect().right+8
  const right=row.getBoundingClientRect().right-12
  const chip=active.getBoundingClientRect()
  if(chip.left<left)row.scrollLeft+=chip.left-left
  else if(chip.right>right)row.scrollLeft+=chip.right-right
 },[place,view,folders,embeddedPhone])
 const topFolders=embeddedPhone?(folderChildren(folders).get('')||[]).filter(f=>!f.system_key):[]
 const historyFolders=embeddedPhone&&generatedRoot?(folderChildren(folders).get(generatedRoot.id)||[]):[]
 const chip=(key,label,count,current,onClick,extra={})=><button key={key} type="button" className={`ul-chip${current?' is-current':''}`} aria-pressed={current} disabled={busy||charactersBusy} onClick={onClick} {...extra}><span>{label}</span>{count!=null&&count!==''&&<small>{count}</small>}</button>
 const nestedCurrent=segment==='all'&&view==='media'&&currentFolder&&!currentFolder.system_key&&!topFolders.some(f=>f.id===currentFolder.id)?currentFolder:null
 const historyFilters=isGeneratedView&&<div className="ul-history-filters" role="group" aria-label="生成历史只读筛选" data-testid="history-filter-bar">
  <Select ariaLabel="按所属项目筛选" className="ul-history-select" value={historyProjectId} onChange={value=>{setHistoryProjectId(value);if(value&&historyWorkflowId&&!(historyFilterOptions.workflows||[]).some(w=>w.id===historyWorkflowId&&w.project_id===value))setHistoryWorkflowId('');setPage(1);dropAllNotice()}} options={projectFilterOptions} disabled={busy}/>
  <Select ariaLabel="按所属画布筛选" className="ul-history-select" value={historyWorkflowId} onChange={value=>{setHistoryWorkflowId(value);setPage(1);dropAllNotice()}} options={workflowFilterOptions} disabled={busy}/>
  <label className="ul-history-finalized"><input type="checkbox" aria-label="仅看定稿" checked={finalizedOnly} disabled={busy} onChange={e=>{setFinalizedOnly(e.target.checked);setPage(1);dropAllNotice()}}/><span>仅看定稿</span></label>
  {!isMobile&&<button type="button" className="ul-history-reset" disabled={busy||!hasHistoryFilter} onClick={resetHistoryFilters}>重置</button>}
 </div>
 const selectionSummary=<>
  <div className="ul-selected" aria-label="已选素材">{selected.slice(0,60).map(item=><button key={item.key} title={`取消选择 ${item.asset.name}`} aria-label={`取消选择 ${item.asset.name}`} disabled={busy} onClick={()=>toggle(item)}><LibraryThumbnail asset={item.asset} thumbnail={item.thumbnail_url}/></button>)}{selected.length>60&&<small>+{selected.length-60}</small>}</div><span aria-live="polite">已选 {selected.length}</span>
  {selected.length>0&&<button disabled={busy} onClick={clearSelection}>清空选择</button>}
 </>
 const embeddedNav=embeddedPhone?<>
  <div className="ul-segments" role="tablist" aria-label="素材分区" data-testid="library-segments">
   <button type="button" role="tab" aria-selected={segment==='all'} data-testid="library-segment-all" className={segment==='all'?'is-current':''} disabled={busy||charactersBusy} onClick={()=>goPlace('all')}>全部素材</button>
   <button type="button" role="tab" aria-selected={segment==='history'} data-testid="library-segment-history" className={segment==='history'?'is-current':''} disabled={busy||charactersBusy||!generatedRoot} onClick={()=>goPlace(generatedRoot.id)}>生成历史</button>
   <button type="button" role="tab" aria-selected={segment==='characters'} data-testid="library-segment-characters" className={segment==='characters'?'is-current':''} disabled={busy||charactersBusy} onClick={openCharacters}>角色卡</button>
  </div>
  {segment!=='characters'&&<div ref={folderChipsRef} className="ul-chips" role="group" aria-label={segment==='history'?'生成历史类型':'文件夹'} data-testid="library-folder-chips">
   <button type="button" className="ul-chip ul-chip-folder-trigger" data-testid="mobile-library-folder-trigger" aria-haspopup="dialog" aria-expanded={folderSheetOpen} aria-label={`切换文件夹，当前：${heading}`} disabled={busy||charactersBusy} onClick={()=>setFolderSheetOpen(true)}><Folder size={16} aria-hidden="true"/>文件夹<ChevronDown size={13} aria-hidden="true"/></button>
   {segment==='history'?<>
    {chip('gen-all','全部',generatedRoot?folderCount(folders,generatedRoot):'',view==='media'&&place===generatedRoot?.id,()=>goPlace(generatedRoot.id))}
    {historyFolders.map(f=>chip(f.id,f.title,folderCount(folders,f),view==='media'&&place===f.id,()=>goPlace(f.id)))}
   </>:<>
    {chip('all','全部',counts.all??'',view==='media'&&place==='all',()=>goPlace('all'))}
    {chip('root','根目录',counts.root??'',view==='media'&&place==='root',()=>goPlace('root'))}
    {topFolders.map(f=>chip(f.id,f.title,folderCount(folders,f),view==='media'&&place===f.id,()=>goPlace(f.id)))}
    {nestedCurrent&&chip(nestedCurrent.id,nestedCurrent.title,folderCount(folders,nestedCurrent),true,()=>goPlace(nestedCurrent.id))}
    {chip('groups','素材组',null,view==='groups',()=>{setFolderSheetOpen(false);goGroups()})}
    {onRemote&&chip('remote','Cupsy 远端',null,false,()=>{setFolderSheetOpen(false);onRemote()})}
    {manage&&chip('new','＋ 新建',null,false,()=>openAction({kind:'newFolder',item:{parent_id:''}}),{'aria-label':'新建文件夹'})}
   </>}
  </div>}
 </>:null
 return <>{embeddedPhone&&view==='media'&&<MobileHeaderSlot active={embeddedPhone}>
  <div className="ul-header-slot-actions" data-testid="mobile-library-header-actions">
   <button type="button" className={`ul-header-slot-btn${searchVisible?' is-active':''}`} data-testid="mobile-library-search-toggle" aria-label={searchVisible?'清空并收起搜索':'搜索素材'} aria-expanded={searchVisible} disabled={busy} onClick={searchVisible?closeSearch:()=>setMobileSearchOpen(true)}><Search size={18} aria-hidden="true"/>{query.trim()&&<span className="ul-mobile-filter-dot" aria-hidden="true"/>}</button>
   <button type="button" className={`ul-header-slot-btn${filterActive||filterSheetOpen?' is-active':''}`} data-testid="mobile-library-filter" aria-haspopup="dialog" aria-expanded={filterSheetOpen} aria-label={`筛选与排序${filterSummary?`，当前：${filterSummary}`:''}`} disabled={busy} onClick={()=>setFilterSheetOpen(true)}><SlidersHorizontal size={17} aria-hidden="true"/>{filterActive&&<span className="ul-mobile-filter-dot" aria-hidden="true"/>}</button>
   {mobileAlbum&&(selecting||result.total>0)&&<button type="button" className="ul-header-slot-btn ul-album-select-mode" data-testid="mobile-library-select-mode" aria-pressed={selecting} disabled={busy} onClick={()=>{if(selecting)clearSelection();setStartSelecting(!selecting)}}>{selecting?'取消':'选择'}</button>}
   {selecting
    ?<button type="button" className="ul-header-slot-upload" aria-label="全选当前筛选" disabled={busy||loading||!result.total} onClick={selectAll}>全选</button>
    :<button type="button" className="ul-header-slot-upload" data-testid="mobile-library-upload-btn" aria-haspopup="dialog" aria-expanded={uploadOptions} aria-label={`上传素材到「${uploadPlace}」`} disabled={busy} onClick={()=>setUploadOptions(true)}><Upload size={16} aria-hidden="true"/><span>上传</span></button>}
  </div>
 </MobileHeaderSlot>}<LibraryShell embedded={embedded} title={title||(browseOnly?'素材库':'选择参考素材')} busy={busy||charactersBusy} hidden={!!context} onClose={close} mobileBrowseIdle={hideMobileBrowseFooter} footerClassName={showMobileBatchBar?'is-mobile-batch-bar':''} navigation={<>
  <MediaFolderTree folders={folders} place={place} active={view==='media'} onPlace={goPlace} expanded={expanded} onToggle={id=>setExpanded(v=>{const next=new Set(v);next.has(id)?next.delete(id):next.add(id);return next})} onAction={openAction} counts={counts} busy={busy||charactersBusy} {...treeExtras}/>
  <div className="ul-nav-extra"><button aria-current={view==='groups'?'true':undefined} className={view==='groups'?'is-current':''} disabled={busy||charactersBusy} onClick={()=>goGroups()}><LayoutGrid size={15} strokeWidth={1.7} aria-hidden="true"/>素材组</button>
  {onRemote&&<button className="ul-remote-link" disabled={busy} onClick={onRemote}>Cupsy 远端素材<ExternalLink size={14} aria-hidden="true"/></button>}</div></>}
 mobileNav={embeddedPhone?embeddedNav:isMobile?<>
  <button type="button" aria-current={view==='media'?'true':undefined} className={view==='media'?'is-current':''} disabled={busy||charactersBusy} onClick={()=>goPlace(place==='@generated'?'all':place)}>本地素材</button>
  <button type="button" aria-current={view==='groups'?'true':undefined} className={view==='groups'?'is-current':''} disabled={busy||charactersBusy} onClick={()=>{setFolderSheetOpen(false);goGroups()}}>素材组</button>
  {browseOnly&&<button type="button" aria-current={view==='characters'?'true':undefined} className={view==='characters'?'is-current':''} disabled={busy||charactersBusy} onClick={openCharacters}>角色卡</button>}
  {onRemote&&<button type="button" className="ul-remote-link" disabled={busy} onClick={()=>{setFolderSheetOpen(false);onRemote()}}>Cupsy 远端<ExternalLink size={13} aria-hidden="true"/></button>}
 </>:null}
 footer={hideMobileBrowseFooter||(embedded&&characterView)?null:(characterView?<>{!isMobile&&<span className="ul-muted">角色卡全局共用，不属于任何项目；在画布提示词中输入 @角色卡名 引用。</span>}<span style={{flex:1}}/><button disabled={charactersBusy} onClick={close}>完成</button></>:<>{mobileAlbum?<div className="ul-album-summary">{selectionSummary}</div>:selectionSummary}
  {manage&&<><button className="btn btn-icon btn-outlined" aria-label={selected.length?transferLabel(folders,selected.map(i=>i.asset)):'移动到文件夹'} title={selectedHasCharacterItem?CHARACTER_MOVE_DISABLED_TITLE:selected.length&&transferMode(folders,selected.map(i=>i.asset))!=='move'?'把已选素材放到文件夹：生成历史中的结果复制一份，其余移动':'把已选素材移动到文件夹（不复制文件）'} disabled={busy||!selected.length||selectedHasCharacterItem} onClick={()=>setMoving(selected.map(i=>i.asset))}><FolderInput size={16}/>{mobileAlbum&&<span>{albumTransfer==='move'?'移动':albumTransfer==='copy'?'复制':'移动/复制'}</span>}</button>
  <button className="btn btn-icon btn-outlined" aria-label="加入素材组" title="把已选素材加入新的或已有的全局素材组" disabled={busy||!selected.length} onClick={()=>openAction({kind:'group'})}><LayoutGrid size={16}/>{mobileAlbum&&<span>素材组</span>}</button>
  <button className="btn btn-icon btn-outlined" aria-label="加入角色卡…" title={selectedImageCount?`把已选的 ${selectedImageCount} 张图片加入角色卡（根目录/普通文件夹的移入，生成历史或其他角色卡的复制一份；非图片跳过）`:'只有图片可以加入角色卡'} disabled={busy||!selectedImageCount} onClick={()=>setCharacterTarget(selected.map(i=>i.asset))}><UserPlus size={16}/>{mobileAlbum&&<span>角色卡</span>}</button>
  <button className="btn btn-icon btn-outlined btn-danger" aria-label="删除" title="永久删除已选素材（删除前预览受影响画布）" disabled={busy||!selected.length} onClick={()=>openAction({kind:'remove'})}><Trash2 size={16}/>{mobileAlbum&&<span>删除</span>}</button></>}
  <button className="btn btn-icon btn-outlined" aria-label="下载" title="下载已选素材" disabled={busy||!selected.length} onClick={()=>run(async()=>{for(const item of selected)await downloadAsset({...item.asset,url:mediaDownloadUrl(item.media_id)})})}><Download size={16}/>{mobileAlbum&&<span>下载</span>}</button>
  {!embedded&&<button disabled={busy} onClick={close}>{browseOnly?'完成':'取消'}</button>}
  {(!browseOnly||canAddToCanvas)&&<button className="btn btn-primary" disabled={busy||!selected.length} onClick={()=>run(async()=>{check(selected);await onApply(selected)})}>{busy?'处理中…':applyLabel||(browseOnly?'添加到当前画布':'添加为节点参考')}</button>}</>)}
 >
 {characterView?<>{!embeddedPhone&&<div className="ul-title"><h3>角色卡</h3></div>}<CharacterLibrary onBusy={setCharactersBusy} openPicker={setPicker} onBeforeDelete={onBeforeDelete} onChanged={()=>{refresh();notifyLibraryChanged({source:'character'})}} onDeleted={(res,meta)=>{const deletedIds=res?.deleted_media_ids||[];if(deletedIds.length){const workflowIds=characterDeleteWorkflowIds(res,meta?.preview);onDeleted?.({...res,deleted_ids:deletedIds,workflow_ids:workflowIds})}notifyLibraryChanged({source:'character_delete',deletedIds});refresh()}}/></>:<>
 {(!embeddedPhone||view==='groups'||currentFolder?.system_key)&&<div className={`ul-title${embeddedPhone&&view==='media'?' is-compact-hint-only':''}`}>{view==='groups'&&groupId&&<button aria-label="返回素材组列表" title="返回素材组列表" disabled={busy} onClick={()=>goGroups()}><ChevronLeft size={15} aria-hidden="true"/></button>}{isMobile&&!embeddedPhone&&view==='media'&&<div className="ul-mobile-title-row" data-testid="mobile-library-top-row"><button type="button" className="ul-mobile-folder-trigger" data-testid="mobile-library-folder-trigger" aria-haspopup="dialog" aria-expanded={folderSheetOpen} aria-label={`切换文件夹，当前：${heading}`} disabled={busy} onClick={()=>setFolderSheetOpen(true)}><Folder size={15} aria-hidden="true"/><span className="ul-mobile-folder-label">{heading}</span><ChevronDown size={14} aria-hidden="true"/></button>{uploadControl}</div>}<h3 className={isMobile&&view==='media'?'is-mobile-hidden':undefined}>{heading}</h3>{currentFolder?.system_key&&view==='media'&&<span className="ul-system-hint"><Lock size={12} data-system-lock="true" aria-hidden="true"/>{isCharacterFolder(currentFolder)?'角色卡托管文件夹 · 由角色卡自动管理':'系统文件夹 · 不可重命名或删除'}</span>}
  {view==='media'&&!isMobile&&<span ref={slideKinds} className="ul-kinds" role="group" aria-label="媒体类型">{Object.entries(kinds).map(([key,label])=><button key={key} disabled={busy} aria-pressed={kind===key} onClick={()=>filter(setKind,key)}>{label}</button>)}</span>}</div>}
 {view==='media'&&(!slottedPhone||searchVisible)&&<div className={`ul-tools${slottedPhone?' is-slotted-search':''}`}><input ref={mobileSearchInputRef} aria-label="搜索素材" placeholder={isTablet?'搜索素材':'搜索素材名称'} value={query} disabled={busy} maxLength={200} onChange={e=>filter(setQuery,e.target.value)} onKeyDown={e=>{if(slottedPhone&&e.key==='Escape'){e.preventDefault();closeSearch()}}}/>
  {isMobile&&!slottedPhone?<button type="button" className={`ul-mobile-filter${filterActive?' is-active':''}`} data-testid="mobile-library-filter" aria-haspopup="dialog" aria-expanded={filterSheetOpen} aria-label={`筛选与排序${filterSummary?`，当前：${filterSummary}`:''}`} disabled={busy} onClick={()=>setFilterSheetOpen(true)}><SlidersHorizontal size={15} aria-hidden="true"/>{filterActive&&<span className="ul-mobile-filter-dot" aria-hidden="true"/>}</button>
  :!isMobile?<Select ariaLabel="排序方式" className="ul-sort-select" value={sort} onChange={value=>filter(setSort,value)} options={sortOptions} disabled={busy}/>:null}
  {!selecting&&<button disabled={busy||loading||!result.total} title="按服务端筛选结果选择全部（含未加载的分页）" aria-label="全选当前筛选" onClick={selectAll}>{isMobile||isTablet?'全选':'全选当前筛选'}</button>}
  {slottedPhone&&<button type="button" className="ul-mobile-search-close" aria-label="收起搜索" onClick={closeSearch}><X size={16} aria-hidden="true"/></button>}
  {!isMobile&&uploadControl}</div>}
 {!isMobile&&historyFilters}
 {view==='groups'&&groupId&&groupDetail&&<div className="ul-tools"><button disabled={busy||!okGroupItems.length} onClick={()=>{try{const usable=browseOnly?okGroupItems:okGroupItems.filter(allowed);selectItems(usable);setNotice(`已选择组内 ${usable.length} 项`)}catch(e){setError(message(e))}}}>选择组内全部可用素材</button>{manage&&<>{deadGroupItems.length>0&&<button disabled={busy} onClick={()=>removeFromGroup(deadGroupItems.map(i=>i.media_id))}>移除 {deadGroupItems.length} 个“已删除”占位</button>}<span style={{flex:1}}/><button disabled={busy} onClick={()=>openAction({kind:'groupEdit',item:groupDetail.group})}>重命名</button><button className="is-danger" disabled={busy} onClick={()=>openAction({kind:'deleteGroup',item:groupDetail.group})}>删除素材组</button></>}</div>}
 {error&&<p className="ul-error" role="alert">{error}</p>}{notice&&<p className="ul-notice" role="status">{notice}</p>}{dragHint&&<p className={`ul-drag-hint${dropTarget?.forbidden?' is-forbidden':''}`} role="status" data-testid="library-drag-hint">{dragHint}</p>}
 {duplicates&&(()=>{const dupMovable=canMoveDuplicates(folders,duplicates.items),dupAllChar=duplicates.items.length>0&&duplicates.items.every(m=>isInCharacterFolder(folders,m));return <div className="ul-duplicate" role="status" aria-label="内容重复的上传"><p>{duplicates.items.length===1?'上传的内容已在库中：':`${duplicates.items.length} 项上传的内容已在库中：`}{duplicates.items.slice(0,3).map((m,i)=><React.Fragment key={m.id}>{i?'；':''}「{m.name}」已在「{placeTitle(folders,m.folder_id||'root')}」中</React.Fragment>)}{duplicates.items.length>3&&` 等 ${duplicates.items.length} 项`}{dupAllChar?'。未重复保存；角色卡文件夹中的素材不可手动移出，可直接引用或点「定位」查看。':!dupMovable?'。未重复保存，也未自动移动（含角色卡文件夹中的素材，不可手动移出）。':'。未重复保存，也未自动移动。'}</p><button disabled={busy} title={`打开「${placeTitle(folders,duplicates.items[0].folder_id||'root')}」并高亮该素材`} onClick={locateDuplicates}>定位</button><button disabled={busy||!dupMovable} title={dupMovable?`移到「${placeTitle(folders,duplicates.target||'root')}」（只改变所在文件夹，不复制文件）`:CHARACTER_DUPLICATE_MOVE_DISABLED_TITLE} onClick={moveDuplicates}>移到当前文件夹</button><button className="btn btn-icon" aria-label="关闭重复提示" title="关闭重复提示" disabled={busy} onClick={dismissDuplicates}><X size={14}/></button></div>})()}
 <div className="ul-scroll" ref={scrollRef} aria-busy={loading}>{loading?<p role="status">正在载入素材…</p>:queryError?<div role="alert" className="ul-error">{queryError}<button onClick={refresh}>重试加载</button></div>
 :view==='groups'?(groupId?groupDetail&&<>
  <LibraryGrid items={okGroupItems} selectedKeys={selectedKeys} onToggle={toggle} busy={busy} isDisabled={item=>!browseOnly&&!allowed(item)} primaryActions={0} onPreview={openItemPreview} mediaSpec={item=>formatMediaSpec(item.asset)} metadata={metadata} tools={itemTools} draggable={manage} onItemDragStart={manage?handleItemDragStart:undefined} onItemDragEnd={manage?handleItemDragEnd:undefined} mobileAlbum={mobileAlbum} selectionMode={selecting}>
   {deadGroupItems.map(i=><article className={`ul-item ul-deleted${i.status==='trashed'?' is-trashed':''}`} key={i.media_id} data-media-id={i.media_id}><div className="ul-card ul-deleted-card" aria-label={`${i.status==='trashed'?'在回收站的素材':'已删除的素材'} ${i.media?.name||''}`.trim()}><span className="ul-deleted-mark" aria-hidden="true"><MediaUnavailableArt variant={i.status==='trashed'?'trashed':'deleted'} size={42}/></span><strong title={i.media?.name}>{i.media?.name||'已删除的素材'}</strong></div><div className="ul-item-meta"><small className="ul-info">{i.status==='deleted'?'已删除':i.status==='trashed'?'任务在回收站':'不存在'}</small><div className="ul-item-tools">{manage&&<button aria-label={`从素材组移除已删除的 ${i.media?.name||'素材'}`} disabled={busy} onClick={()=>removeFromGroup([i.media_id])}>移除</button>}</div></div></article>)}
  </LibraryGrid>
  {!groupItems.length&&<div className="ul-empty-center ila-empty-block"><LibraryEmptyArt kind="groups"/><p className="ul-muted">此素材组没有成员。</p></div>}</>
  :<><div className="ul-grid ul-group-grid">{(groups||[]).map(g=><article className="ul-item ul-folder ul-group-card" key={g.id}><button className="ul-card" aria-label={`打开素材组 ${g.title}`} disabled={busy} onClick={()=>goGroups(g.id)}><span className="ul-folder-icon" aria-hidden="true"><LayoutGrid size={20} strokeWidth={1.6}/></span><strong title={g.title}>{g.title}</strong></button><small>{g.member_count} 项{g.deleted_count?` · ${g.deleted_count} 已删除`:''}</small><div className="ul-item-tools">{manage&&<LibraryMore name={`素材组 ${g.title}`}><button onClick={()=>openAction({kind:'groupEdit',item:g})}>重命名</button><button className="is-danger" onClick={()=>openAction({kind:'deleteGroup',item:g})}>删除素材组</button></LibraryMore>}</div></article>)}</div>
  {groups&&!groups.length&&<div className="ul-empty-center ila-empty-block" role="status"><LibraryEmptyArt kind="groups"/><p className="ul-muted">还没有素材组。在素材中选中素材后点底部“加入素材组”。素材组为全局，所有项目可用。</p></div>}</>)
 :<>
 <LibraryGrid items={pageMediaItems} itemClass={item=>focus.current.has(item.media_id)?'is-focus':''} selectedKeys={selectedKeys} onToggle={toggle} busy={busy} isDisabled={item=>!browseOnly&&!allowed(item)} primaryActions={0} onPreview={openItemPreview} mediaSpec={item=>formatMediaSpec(item.asset)} badges={provenanceBadges} metadata={metadata} tools={itemTools} draggable={manage} onItemDragStart={manage?handleItemDragStart:undefined} onItemDragEnd={manage?handleItemDragEnd:undefined} mobileAlbum={mobileAlbum} selectionMode={selecting}>
  {childFolders.map(f=><article className={`ul-item ul-folder${dropTarget?.id===f.id?(dropTarget.forbidden?' is-drop-forbidden':' is-drop-target'):''}`} key={f.id} data-folder-id={f.id} {...(manage?{onDragOver:e=>handleFolderDragOver(e,f),onDragLeave:e=>handleFolderDragLeave(e,f),onDrop:e=>handleFolderDrop(e,f)}:{})}><button className="ul-card" onClick={()=>goPlace(f.id)} aria-label={`打开文件夹 ${f.title}`}><span className="ul-folder-icon" aria-hidden="true">{React.createElement(folderIcon(f),{size:20,strokeWidth:1.6})}</span><strong title={f.title}>{f.title}</strong></button><small>{f.media_count}</small></article>)}
 </LibraryGrid>
 {!result.items.length&&!childFolders.length&&(embedded
  ?<MobileLibraryEmpty filtered={hasMediaFilter} history={historyActive} character={isCharacterFolder(currentFolder)} all={place==='all'} busy={busy}
    onReset={resetMediaFilter} onUpload={isMobile?()=>setUploadOptions(true):pickFiles} onAll={()=>goPlace('all')}/>
  :<div className="ul-empty-center ila-empty-block"><LibraryEmptyArt kind={query||kind!=='all'||hasHistoryFilter?'search':currentFolder?.system_key&&!isCharacterFolder(currentFolder)?'generated':'folder'}/><p className="ul-muted">{hasHistoryFilter?'没有符合当前筛选的生成结果。':isCharacterFolder(currentFolder)?'这里还没有角色卡素材。':currentFolder?.system_key?'这里还没有生成结果。':'没有符合当前筛选的素材'}{(query||kind!=='all'||hasHistoryFilter)&&<button onClick={resetMediaFilter}>清除筛选</button>}</p></div>)}
 {(!embeddedPhone||Math.max(1,Math.ceil(result.total/LIMIT))>1)&&<div className="ul-pager"><button disabled={page<=1||busy} onClick={()=>setPage(page-1)}>上一页</button><span>{result.total} 项 · 第 {page} / {Math.max(1,Math.ceil(result.total/LIMIT))} 页</span><button disabled={page*LIMIT>=result.total||busy} onClick={()=>setPage(page+1)}>下一页</button></div>}</>}
 </div></>}<input ref={fileRef} type="file" multiple accept="image/*,video/*,audio/*" hidden onChange={e=>{const files=[...e.target.files];e.target.value='';upload(files)}}/>
 </LibraryShell>
 {action&&<LibraryOrganization key={`${action.kind}:${action.item?.id||''}`} action={action} folders={folders} selection={action.items||selected} onClose={()=>setAction(null)} onDone={result=>{const done=action;setAction(null);if(done.kind==='renameMedia'&&result){setSelected(current=>current.map(i=>i.key===result.id?mediaItem(result):i));setNotice(`已重命名为“${result.name}”`)}if(['remove','group'].includes(done.kind)&&!done.items)setSelected([]);if(done.kind==='group')setNotice('已加入素材组')
  // LIBRARY-OPS-FIX E5: every library change confirms itself in the status line.
  if(done.kind==='remove'&&result){const count=result.deleted_ids?.length||0,missing=result.missing?.length||0;setNotice(`已永久删除 ${count} 个素材${missing?`（${missing} 项已不存在，已跳过）`:''}`)}
  if(done.kind==='groupEdit'&&result)setNotice(`已重命名素材组为“${result.title||result.group?.title||''}”`)
  if(done.kind==='deleteGroup')setNotice(`已删除素材组“${done.item.title}”，组内素材保留`)
  if(done.kind==='newFolder'&&result)setNotice(`已新建文件夹“${result.title}”`)
  if(done.kind==='folder'&&result)setNotice(`已保存文件夹“${result.title}”`)
  if(done.kind==='deleteFolder')setNotice(`已删除文件夹“${done.item.title}”`);if(done.kind==='deleteGroup'&&groupId===done.item.id)goGroups();if(done.kind==='deleteFolder'&&place===done.item.id)goPlace('all');refresh()}} onBeforeDelete={onBeforeDelete} onDeleted={deleted}/>}
 {moving&&<MoveToFolderDialog media={moving} onClose={()=>setMoving(null)} onDone={outcome=>{setMoving(null);setNotice(outcome.text);setSelected(current=>current.map(i=>{const m=outcome.moved.find(x=>x.id===i.key);return m?mediaItem(m):i}));refresh()}}/>}
 {picker&&<UnifiedAssetLibrary key="character-picker" title={picker.title} applyLabel={picker.applyLabel} allowedKinds={picker.kinds} selectionLimit={picker.limit} onApply={async items=>{await picker.onApply(items);if(alive.current)setPicker(null)}} onClose={()=>setPicker(null)}/>}
 {preview&&createPortal(<div className="ul-preview-host"><MediaPreview key={preview.id||preview.url} asset={preview} onClose={()=>setPreview(null)} onUseAsReference={onUseAsReference?asset=>{setPreview(null);useItemAsReference(asset)}:null}/></div>,document.body)}
 {editing&&createPortal(<React.Suspense fallback={<div className="ul-subdialog" role="status">正在加载编辑器…</div>}><ImageAssetEditor asset={editing} onSave={saveEdited} onClose={()=>setEditing(null)}/></React.Suspense>,document.body)}
 {isMobile&&<BottomSheet open={uploadOptions} onClose={()=>setUploadOptions(false)} title="上传素材" subtitle={`目标位置：${uploadPlace}`} height="auto" className="ul-mobile-upload-sheet" testId="mobile-library-upload-sheet">
  <div className="ul-mobile-upload-body">
   <FolderSelect label="上传到" folders={folders} options={uploadFolderOptions(folders)} value={uploadTarget} onChange={setUploadTarget} onCreated={()=>refresh()} disabled={busy}/>
   <p className="ul-mobile-upload-note">上传的素材属于全局素材库，所有项目可见；上传成功后会自动选中。</p>
   <button type="button" className="btn btn-primary ul-mobile-upload-pick" disabled={busy} onClick={()=>{setUploadOptions(false);fileRef.current?.click()}}><Upload size={16} aria-hidden="true"/>选择本地文件</button>
  </div>
 </BottomSheet>}
 {isMobile&&<BottomSheet open={folderSheetOpen&&view==='media'} onClose={()=>setFolderSheetOpen(false)} title="选择文件夹" height="tall" className="ul-mobile-folder-sheet" testId="mobile-library-folder-sheet">
  <MediaFolderTree folders={folders} place={place} active={view==='media'} onPlace={v=>{goPlace(v);setFolderSheetOpen(false)}} expanded={expanded} onToggle={id=>setExpanded(v=>{const next=new Set(v);next.has(id)?next.delete(id):next.add(id);return next})} onAction={a=>{setFolderSheetOpen(false);openAction(a)}} counts={counts} busy={busy||charactersBusy} {...treeExtras}/>
 </BottomSheet>}
 {isMobile&&<BottomSheet open={filterSheetOpen&&view==='media'} onClose={()=>setFilterSheetOpen(false)} title="筛选与排序" height="auto" className="ul-mobile-filter-sheet" testId="mobile-library-filter-sheet">
  <fieldset className="ul-filter-group"><legend>媒体类型</legend><div role="radiogroup" aria-label="媒体类型">{Object.entries(kinds).map(([key,label])=><button key={key} type="button" role="radio" aria-checked={kind===key} disabled={busy} onClick={()=>filter(setKind,key)}>{label}</button>)}</div></fieldset>
  <fieldset className="ul-filter-group"><legend>排序方式</legend><div role="radiogroup" aria-label="排序方式">{MOBILE_MEDIA_SORT_OPTIONS.map(o=><button key={o.value} type="button" role="radio" aria-checked={sort===o.value} disabled={busy} onClick={()=>filter(setSort,o.value)}>{o.label}</button>)}</div></fieldset>
  {historyFilters}
  <div className="ul-filter-actions"><button type="button" disabled={busy||!filterActive} onClick={()=>{filter(setKind,'all');filter(setSort,'newest');resetHistoryFilters()}}>重置</button><button type="button" className="btn btn-primary" onClick={()=>setFilterSheetOpen(false)}>完成</button></div>
 </BottomSheet>}
 {characterTarget&&<AddMediaToCharacterDialog items={characterTarget} folders={folders} onClose={()=>{setCharacterTarget(null);refresh()}} onAdded={(character,result)=>setNotice(characterTarget.length===1?`已把“${characterTarget[0].name}”加入角色卡“${character.name}”`:`已把 ${result?.added||0} 张图片加入角色卡“${character.name}”`)}/>}
 {voiceTarget&&<SetCharacterVoiceDialog media={voiceTarget} folders={folders} onClose={()=>{setVoiceTarget(null);refresh()}} onSet={character=>setNotice(`已把“${voiceTarget.name}”设为角色卡“${character.name}”的声音`)}/>}
 </>
}
