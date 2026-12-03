import React from 'react'
import {ChevronRight,ChevronDown,Folder,Lock,Music,Users,Mountain,Box,Palette,Library,Inbox,History,FolderPlus} from 'lucide-react'
import LibraryMore from './LibraryMore'
import {folderChildren,folderCount,GENERATED,CHARACTERS,isCharacterFolder} from './mediaLibrary'
const ICONS={music:Music,character:Users,scene:Mountain,prop:Box,style:Palette}
export const folderIcon=folder=>folder?.system_key===GENERATED?History:isCharacterFolder(folder)?Users:ICONS[folder?.icon]||Folder
// Left navigation of the global library (UI-W1-LIBRARY-20261203, producer decision Q2 12-03): 全部素材, then 根目录 as the
// parent of the user folders (items not in any folder live in 根目录 itself), then the locked system folders “生成历史” and
// “角色卡”. With onCharacters (browse mode) the “角色卡” row is the single entry of the character cards view; its managed
// 角色卡/<name> subfolders stay ordinary media places. manage=false (reference picker) hides folder management.
export const ROOT_TREE_KEY='root'
export default function MediaFolderTree({folders,place,active,onPlace,expanded,onToggle,onAction,counts,busy,dropTarget=null,onFolderDragOver,onFolderDragLeave,onFolderDrop,manage=true,onCharacters=null,charactersActive=false}){
 const children=folderChildren(folders)
 const dropClass=id=>dropTarget?.id===id?(dropTarget.forbidden?' is-drop-forbidden':' is-drop-target'):''
 const dragProps=folder=>onFolderDragOver?{onDragOver:e=>onFolderDragOver(e,folder),onDragLeave:e=>onFolderDragLeave(e,folder),onDrop:e=>onFolderDrop(e,folder)}:{}
 const row=(folder,depth)=>{const kids=children.get(folder.id)||[],open=expanded.has(folder.id),system=!!folder.system_key,characterManaged=isCharacterFolder(folder),characterEntry=!!onCharacters&&folder.system_key===CHARACTERS,Icon=folderIcon(folder),current=characterEntry?charactersActive:active&&place===folder.id
  return <li key={folder.id} role="none">
   <div className={`ul-tree-row${current?' is-current':''}${system?' is-system':''}${dropClass(folder.id)}`} style={{'--depth':depth}} data-folder-id={folder.id} data-system-folder={system?'true':undefined} {...dragProps(folder)}>
    {kids.length?<button className="ul-tree-toggle" aria-label={`${open?'收起':'展开'} ${folder.title}`} aria-expanded={open} disabled={busy} onClick={()=>onToggle(folder.id)}>{open?<ChevronDown size={14} aria-hidden="true"/>:<ChevronRight size={14} aria-hidden="true"/>}</button>:<span className="ul-tree-toggle" aria-hidden="true"/>}
    <button className="ul-tree-item" aria-current={current?'true':undefined} aria-label={`文件夹 ${folder.title}${system?'（系统文件夹）':''}`} title={characterEntry?'角色卡：打开角色卡库（新建、改名、参考图与声音）；各角色的托管素材文件夹在下方，系统文件夹不可重命名或删除':characterManaged?`${folder.title}：角色卡托管文件夹，由角色卡自动同步，请在角色卡界面增删素材或改名`:system?`${folder.title}：系统文件夹，不可重命名或删除；内部结果可复制或删除`:folder.title} disabled={busy} onClick={()=>characterEntry?onCharacters():onPlace(folder.id)}>
     <Icon size={15} strokeWidth={1.7} aria-hidden="true"/><span>{folder.title}</span>{system&&<Lock className="ul-tree-lock" data-system-lock="true" size={12} aria-label="系统文件夹（已锁定）"/>}<small>{folderCount(folders,folder)}</small>
    </button>
    {!system&&manage&&<LibraryMore menu name={`文件夹 ${folder.title}`}><button onClick={()=>onAction({kind:'newFolder',item:{parent_id:folder.id}})}>新建子文件夹</button><button onClick={()=>onAction({kind:'folder',item:folder})}>重命名／移动</button><button className="is-danger" onClick={()=>onAction({kind:'deleteFolder',item:folder})}>删除文件夹</button></LibraryMore>}
   </div>
   {kids.length>0&&open&&<ul role="group">{kids.map(k=>row(k,depth+1))}</ul>}
  </li>}
 const top=children.get('')||[],userTop=top.filter(f=>!f.system_key),systemTop=top.filter(f=>f.system_key),rootOpen=expanded.has(ROOT_TREE_KEY),rootCurrent=active&&place==='root'
 return <nav className={`ul-tree${manage?'':' is-readonly'}`} aria-label="素材文件夹">
  <button className={`ul-tree-top${active&&place==='all'?' is-current':''}`} aria-current={active&&place==='all'?'true':undefined} disabled={busy} onClick={()=>onPlace('all')}><Library size={15} strokeWidth={1.7} aria-hidden="true"/><span>全部素材</span><small>{counts.all??''}</small></button>
  <ul className="ul-tree-list">
   <li role="none" className="ul-tree-root">
    <div className={`ul-tree-row ul-tree-root-row${rootCurrent?' is-current':''}${dropClass('root')}`} style={{'--depth':0}} data-folder-id="root" {...dragProps(null)}>
     {userTop.length?<button className="ul-tree-toggle" aria-label={`${rootOpen?'收起':'展开'} 根目录`} aria-expanded={rootOpen} disabled={busy} onClick={()=>onToggle(ROOT_TREE_KEY)}>{rootOpen?<ChevronDown size={14} aria-hidden="true"/>:<ChevronRight size={14} aria-hidden="true"/>}</button>:<span className="ul-tree-toggle" aria-hidden="true"/>}
     <button className="ul-tree-item" aria-current={rootCurrent?'true':undefined} title="根目录：不在任何文件夹中的素材；用户文件夹都建在根目录下" disabled={busy} onClick={()=>onPlace('root')}><Inbox size={15} strokeWidth={1.7} aria-hidden="true"/><span>根目录</span><small>{counts.root??''}</small></button>
    </div>
    {userTop.length>0&&rootOpen&&<ul role="group">{userTop.map(f=>row(f,1))}</ul>}
   </li>
   {systemTop.map(f=>row(f,0))}
  </ul>
  {manage&&<button className="ul-tree-new" disabled={busy} onClick={()=>onAction({kind:'newFolder',item:{parent_id:''}})}><FolderPlus size={14} aria-hidden="true"/>新建文件夹</button>}
 </nav>
}
