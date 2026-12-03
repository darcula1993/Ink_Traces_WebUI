import React,{useEffect,useState} from 'react'
import {UserRound} from 'lucide-react'
import LibraryDialog from './LibraryDialog'
import {CharacterKindSelect,CharacterNameInput,CharacterDescriptionInput} from './CharacterFields'
import {listCharacters,createCharacter,addLibraryImage} from '../../lib/characterApi'
import {notifyLibraryChanged} from '../../lib/librarySync'
import {CHARACTER_IMAGE_LIMIT,CHARACTER_DESCRIPTION_MAX,characterNameError,characterErrorMessage,descriptionLength} from '../../lib/characterRules'
import {characterImagePlan,describeImagePlan} from './characterPlacement'
import './characterLibrary.css'
// UI-W1-LIBRARY-20261203 (I-07): global library item menu → “加入角色卡…”. Same flow as the canvas AddToCharacterDialog
// (pick an existing card or create one), but the image is a library item: it goes through the existing
// POST /api/characters/<id>/images {source:'library', asset_ref:{source:'media',id}} and the server applies the 11-22 rule —
// an item in 根目录 or a user folder is moved into 「角色卡 / <name>」, one in 生成历史 or another character's folder is
// hard-link copied as an independent library item (the original stays).
// UI-W2-FOLLOWUPS-20261203: `items` (batch bar) or `media` (single item). The wording is computed per chosen card
// (characterPlacement), so adding an image that is already this card's reference says so instead of “复制”.
// One request per image (the endpoint takes one library ref); the result counts what the server actually did.
export default function AddMediaToCharacterDialog({media,items:itemsProp,folders=[],onClose,onAdded}){
 const items=itemsProp||(media?[media]:[])
 const [characters,setCharacters]=useState(null),[mode,setMode]=useState('existing'),[chosen,setChosen]=useState(''),[name,setName]=useState(''),[kind,setKind]=useState('character'),[description,setDescription]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('')
 useEffect(()=>{let active=true;listCharacters().then(list=>{if(!active)return;setCharacters(list);if(!list.length)setMode('new');else setChosen(list.find(c=>(c.images||[]).length<CHARACTER_IMAGE_LIMIT)?.id||'')}).catch(e=>{if(active){setCharacters([]);setError(characterErrorMessage(e,'角色卡列表加载失败'))}});return()=>{active=false}},[])
 const list=characters||[],nameError=mode==='new'&&name?characterNameError(name,list):''
 const target=list.find(c=>c.id===chosen),full=c=>(c.images||[]).length>=CHARACTER_IMAGE_LIMIT
 const ctx={folders,characters:list}
 const displayName=mode==='new'?(name.trim()||'角色名'):(target?.name||'角色名')
 const plan=mode==='new'?characterImagePlan(items,{id:'__new__',name:displayName,images:[]},ctx):target?characterImagePlan(items,target,ctx):null
 const imageCount=items.filter(item=>item?.kind==='image').length
 const nothingToAdd=!!plan&&plan.add.length===0
 const limitError=plan&&plan.limitExceeded?`角色卡“${displayName}”还能加入 ${plan.left} 张图（上限 ${CHARACTER_IMAGE_LIMIT} 张），待加入 ${plan.add.length} 张，请减少选择或先在角色卡库删除部分图片`:''
 async function confirm(){
  setError('')
  if(mode==='new'){const issue=characterNameError(name,list)||(descriptionLength(description)>CHARACTER_DESCRIPTION_MAX?`文字描述最多 ${CHARACTER_DESCRIPTION_MAX} 字`:'');if(issue){setError(issue);return}}
  else if(!target){setError('请选择一个角色卡');return}
  if(limitError){setError(limitError);return}
  if(nothingToAdd){setError(describeImagePlan(plan,displayName)||'没有可加入的图片');return}
  setBusy(true)
  let character=target
  const result={added:0,moved:0,copied:0,stays:0,sameContent:0,failed:[]}
  try{
   if(mode==='new'){character=await createCharacter({name:name.trim(),description,kind});setCharacters(v=>[...(v||[]),character]);setChosen(character.id);setMode('existing');notifyLibraryChanged({source:'character'})}
   const toAdd=characterImagePlan(items,character,ctx).add
   let count=(character.images||[]).length
   for(const {item,placement} of toAdd){
    try{
     const res=await addLibraryImage(character.id,{source:'media',id:item.id})
     const next=(res?.character?.images||[]).length
     if(res?.character&&next<=count)result.sameContent++ // the server reused an identical image already on the card
     else{result.added++;if(placement==='copy')result.copied++;else if(placement==='stays')result.stays++;else result.moved++}
     if(res?.character){character=res.character;count=next}
    }catch(e){result.failed.push(`${item.name||item.id}：${characterErrorMessage(e)}`)}
   }
   notifyLibraryChanged({source:'character'})
   if(result.added)onAdded?.(character,result)
   const lines=[]
   if(result.added){
    const how=[result.moved&&`${result.moved} 张移入「角色卡 / ${character.name}」`,result.copied&&`${result.copied} 张复制了一份独立素材（原素材保留在原处）`,result.stays&&`${result.stays} 张原已在该角色卡文件夹`].filter(Boolean).join('，')
    lines.push(`已把 ${result.added} 张图片加入角色卡“${character.name}”${how?`：${how}`:''}。`)
   }
   const alreadyCount=(plan?.already.length||0)+result.sameContent
   if(alreadyCount)lines.push(`${alreadyCount} 张已在角色卡“${character.name}”中（同一素材或内容相同），未重复加入。`)
   if(plan?.blocked.length)lines.push(`${plan.blocked.length} 个素材已用作该角色卡的声音，未加入。`)
   if(plan?.skippedNonImage)lines.push(`${plan.skippedNonImage} 个非图片素材已跳过。`)
   if(result.failed.length){if(!result.added&&!alreadyCount){setError(`加入角色卡失败：${result.failed.join('；')}`);return}lines.push(`${result.failed.length} 张加入失败：${result.failed.join('；')}`)}
   setDone(lines.join('\n'))
  }catch(e){setError(mode==='new'&&character&&character!==target?`已新建角色卡“${character.name}”，但加入图片失败：${characterErrorMessage(e)}`:characterErrorMessage(e,'加入角色卡失败'))}
  finally{setBusy(false)}
 }
 if(done)return <LibraryDialog title="加入角色卡" cancelLabel="关闭" onClose={onClose}><p role="status" data-testid="add-character-result" style={{whiteSpace:'pre-line'}}>{done}</p></LibraryDialog>
 const first=items.find(item=>item?.kind==='image')
 const planText=plan?describeImagePlan(plan,displayName):''
 return <LibraryDialog title={imageCount>1?`加入角色卡（${imageCount} 张图片）`:'加入角色卡'} className="ul-add-character" busy={busy} error={error&&error!==nameError?error:limitError} confirmLabel={mode==='new'?'新建并加入':'加入角色卡'} disabled={!characters||mode==='existing'&&!target||mode==='new'&&!!nameError||!!limitError||nothingToAdd} onClose={onClose} onConfirm={confirm}>
  <div className="cl-pick-preview">{first&&(first.thumbnail_url||first.url)&&<img src={first.thumbnail_url||first.url} alt=""/>}<span data-testid="add-character-placement">{planText||'选择角色卡后显示这些图片会被移入还是复制。'}</span></div>
  <div className="cl-pick-mode" role="group" aria-label="加入方式"><button aria-pressed={mode==='existing'} disabled={busy||!list.length} onClick={()=>{setMode('existing');setError('')}}>选择已有角色卡</button><button aria-pressed={mode==='new'} disabled={busy} onClick={()=>{setMode('new');setError('')}}>新建角色卡</button></div>
  {!characters?<p role="status">正在载入角色卡…</p>:mode==='existing'?<ul className="cl-pick" role="radiogroup" aria-label="选择角色卡">{list.map(c=>{const cover=[...(c.images||[])].sort((a,b)=>(a.position??0)-(b.position??0))[0];return <li key={c.id}><button role="radio" aria-checked={c.id===chosen} disabled={busy||full(c)} aria-label={`${c.name}${full(c)?`（已满 ${CHARACTER_IMAGE_LIMIT} 张）`:''}`} onClick={()=>{setChosen(c.id);setError('')}}>{cover?<img src={cover.thumbnail_url||cover.url} alt="" width={36} height={36} style={{objectFit:'cover',borderRadius:6}}/>:<UserRound size={20} aria-hidden="true"/>}<span>{c.name}</span><small className="ul-muted">{(c.images||[]).length}/{CHARACTER_IMAGE_LIMIT}{full(c)?' · 已满':''}</small></button></li>})}</ul>
  :<><CharacterKindSelect value={kind} disabled={busy} onChange={setKind}/><CharacterNameInput autoFocus value={name} kind={kind} error={nameError} onChange={v=>{setName(v);setError('')}} onEnter={confirm}/><CharacterDescriptionInput value={description} kind={kind} onChange={setDescription}/></>}
 </LibraryDialog>
}
