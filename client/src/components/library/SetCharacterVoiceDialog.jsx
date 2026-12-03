import React,{useEffect,useState} from 'react'
import {AudioLines,UserRound} from 'lucide-react'
import LibraryDialog from './LibraryDialog'
import {listCharacters,addLibraryVoiceAudio} from '../../lib/characterApi'
import {notifyLibraryChanged} from '../../lib/librarySync'
import {characterErrorMessage,voiceIsAudio} from '../../lib/characterRules'
import {characterVoicePlan,describeVoicePlan} from './characterPlacement'
import './characterLibrary.css'
// UI-W2-FOLLOWUPS-20261203 (I-07): audio library item → “设为角色声音…”. Uses the existing
// POST /api/characters/<id>/voice-audio {source:'library', asset_ref:{source:'media',id}}; the server applies the 11-22 rule
// (move from root/user folder, hard-link copy from 生成历史 / another card, the replaced voice goes back to 根目录).
export default function SetCharacterVoiceDialog({media,folders=[],onClose,onSet}){
 const [characters,setCharacters]=useState(null),[chosen,setChosen]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('')
 useEffect(()=>{let active=true;listCharacters().then(list=>{if(!active)return;setCharacters(list);setChosen(list.find(c=>!characterVoicePlan(media,c,{folders,characters:list}).error)?.id||list[0]?.id||'')}).catch(e=>{if(active){setCharacters([]);setError(characterErrorMessage(e,'角色卡列表加载失败'))}});return()=>{active=false}},[]) // eslint-disable-line react-hooks/exhaustive-deps
 const list=characters||[],target=list.find(c=>c.id===chosen)
 const plan=target?characterVoicePlan(media,target,{folders,characters:list}):null
 async function confirm(){
  setError('')
  if(!target){setError('请选择一个角色卡');return}
  if(plan?.error){setError(plan.error);return}
  setBusy(true)
  try{
   await addLibraryVoiceAudio(target.id,{source:'media',id:media.id})
   notifyLibraryChanged({source:'character'})
   onSet?.(target)
   const where=plan.placement==='copy'?`在「角色卡 / ${target.name}」中复制了一份独立素材，原素材保留在原处`:plan.placement==='stays'?'素材原已在该角色卡文件夹':`已移入素材库「角色卡 / ${target.name}」子文件夹`
   setDone(`已把“${media.name}”设为角色卡“${target.name}”的声音：${where}。${plan.replaces?`原声音“${plan.replaces}”已移回根目录（未删除）。`:''}`)
  }catch(e){setError(characterErrorMessage(e,'设置角色声音失败'))}
  finally{setBusy(false)}
 }
 if(done)return <LibraryDialog title="设为角色声音" cancelLabel="关闭" onClose={onClose}><p role="status" data-testid="set-voice-result">{done}</p></LibraryDialog>
 return <LibraryDialog title="设为角色声音" className="ul-add-character" busy={busy} error={error} confirmLabel={plan?.replaces?'替换声音':'设为声音'} disabled={!characters||!target||!!plan?.error} onClose={onClose} onConfirm={confirm}>
  <div className="cl-pick-preview"><AudioLines size={22} aria-hidden="true"/><span data-testid="set-voice-placement">{!characters?'正在载入角色卡…':!list.length?'还没有角色卡，请先在「角色卡」中新建。':plan?describeVoicePlan(plan,target.name):'请选择角色卡'}</span></div>
  {characters&&list.length>0&&<ul className="cl-pick" role="radiogroup" aria-label="选择角色卡">{list.map(c=>{const cover=[...(c.images||[])].sort((a,b)=>(a.position??0)-(b.position??0))[0],hasVoice=voiceIsAudio(c.voice);return <li key={c.id}><button role="radio" aria-checked={c.id===chosen} disabled={busy} aria-label={`${c.name}${hasVoice?'（已有声音）':''}`} onClick={()=>{setChosen(c.id);setError('')}}>{cover?<img src={cover.thumbnail_url||cover.url} alt="" width={36} height={36} style={{objectFit:'cover',borderRadius:6}}/>:<UserRound size={20} aria-hidden="true"/>}<span>{c.name}</span><small className="ul-muted">{hasVoice?`声音：${c.voice.name||'参考音频'}`:'未设声音'}</small></button></li>})}</ul>}
 </LibraryDialog>
}
