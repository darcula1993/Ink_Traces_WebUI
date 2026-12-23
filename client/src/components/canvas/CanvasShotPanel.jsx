import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,Film,GripVertical,Image as ImageIcon,MoreHorizontal,Music} from 'lucide-react'
import SidebarMenu from './SidebarNavigationMenu'
import {menuPosition} from './SidebarMenu'
import {mediaKind} from '../../lib/canvasReferences'
import {SHOT_NAME_MAX,proposeShots,shotKindState,shotLabel,shotNodes} from '../../lib/canvasShots'
import './canvasShots.css'

const KINDS=[['image','画面',ImageIcon],['video','视频',Film],['audio','声音',Music]]
const STATE_LABELS={done:'已有',busy:'进行中',failed:'失败',empty:'未生成'}

function ShotThumb({nodes,isGone}) {
 const image=nodes.find(node=>mediaKind(node)==='image'&&node.asset?.url&&!isGone(node.asset)),video=nodes.find(node=>mediaKind(node)==='video')
 const poster=image?(image.asset.thumbnail_url||image.asset.thumbnail||image.asset.url):null
 return <span className="cv-shot-thumb" aria-hidden="true">{poster?<img src={poster} alt="" loading="lazy" draggable={false}/>:video?<Film size={14}/>:<ImageIcon size={14}/>}</span>
}

// CANVAS-SHOTS-20261223: rail panel 「镜头」. The list order is the shot order used by the numbers on the canvas, the
// preview and the export. Nothing here starts a generation; every change is one undoable canvas edit.
export default function CanvasShotPanel({document,selectedIds=[],disabled=false,isGone=()=>false,onPropose,onCreate,onReorder,onRename,onDissolve,onLocate,onUndo,onRedo}) {
 const shots=document.shots||[],nodesById=useMemo(()=>new Map(document.nodes.map(node=>[node.id,node])),[document.nodes])
 const proposal=useMemo(()=>proposeShots(document),[document.nodes,document.edges,document.shots])
 const [menu,setMenu]=useState(null),[rename,setRename]=useState(null),[drag,setDrag]=useState(null),[notice,setNotice]=useState('')
 const root=useRef(null),list=useRef(null),refocus=useRef(null)
 const joinable=selectedIds.filter(id=>nodesById.has(id)&&nodesById.get(id).type!=='text')
 // Keyboard focus stays with the shot that was just changed: a moved row keeps the button that moved it (or its pair at
 // either end of the list); a renamed one, or the neighbour of a removed one, gets its main button.
 useLayoutEffect(()=>{
  const wanted=refocus.current;if(!wanted)return;refocus.current=null
  const row=wanted.id&&list.current?.querySelector(`[data-shot-id="${CSS.escape(wanted.id)}"]`)
  const button=wanted.move?row?.querySelector(`[data-move="${wanted.move}"]:not(:disabled)`)||row?.querySelector('[data-move]:not(:disabled)'):row?.querySelector('.cv-shot-main')||root.current?.querySelector('.cv-shot-footer button:not(:disabled)')
  button?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'})
 },[shots,rename])
 const move=(shot,index,step)=>{refocus.current={id:shot.id,move:step<0?'up':'down'};setNotice(`“${shotLabel(shot,nodesById)}”已改为镜头 ${index+step+1}`);onReorder(shot.id,index+step)}
 const drop=index=>{const source=drag;setDrag(null);if(!source||source.over==null)return;const from=shots.findIndex(shot=>shot.id===source.id);if(from<0||from===index)return;setNotice(`“${shotLabel(shots[from],nodesById)}”已改为镜头 ${index+1}`);onReorder(source.id,index)}
 const pending=useRef(null);pending.current={rename,onRename}
 const endRename=()=>{pending.current.rename=null;setRename(null)}
 const commit=()=>{const value=rename;endRename();if(value)onRename(value.id,value.name)}
 // Clicking the canvas closes a floating panel before the input loses focus; the typed name is kept like on any other blur.
 useEffect(()=>()=>{const {rename:value,onRename:save}=pending.current;if(value)save(value.id,value.name)},[])
 // The closing menu hands the focus back to its button first; an input mounted before that would blur and close at once.
 const renameFromMenu=shot=>{setMenu(null);requestAnimationFrame(()=>setRename({id:shot.id,name:shot.name}))}
 const dissolve=(shot,index)=>{setMenu(null);refocus.current={id:(shots[index+1]||shots[index-1])?.id};onDissolve(shot)}
 // Panels keep canvas shortcuts to themselves; undo has to work here because the edit was made here.
 const onKeyDown=event=>{
  const key=event.key.toLowerCase();if(!(event.ctrlKey||event.metaKey)||event.altKey||!['z','y'].includes(key)||event.target.matches('input'))return
  event.preventDefault();event.stopPropagation();if(disabled)return
  if(key==='y'||event.shiftKey)onRedo?.();else onUndo?.()
 }
 const missing=shots.filter(shot=>shotKindState(shot,nodesById,'video',{isGone})!=='done').length
 const menuShot=shots.find(shot=>shot.id===menu?.id)
 const proposalText=proposal.shots.length?`将画布上 ${proposal.shots.length} 个镜头${shots.length?'编到最后':'按位置编号'}，先预览再确认`:'没有可编号的节点'
 return <div ref={root} className="cv-panel-shots" onKeyDown={onKeyDown}>
  <p className="cv-sr-only" role="status">{notice}</p>
  {shots.length>0?<>
   <div className="cv-shot-summary" data-testid="shot-summary"><strong>{shots.length} 个镜头</strong><span>{missing?`${missing} 个还没有视频`:'视频齐全'}</span></div>
   <ol className="cv-shot-list" ref={list} aria-label="镜头顺序">{shots.map((shot,index)=>{
    const nodes=shotNodes(shot,nodesById),label=shotLabel(shot,nodesById),selected=shot.nodeIds.some(id=>selectedIds.includes(id))
    const states=KINDS.map(([kind,name,Icon])=>({kind,name,Icon,state:shotKindState(shot,nodesById,kind,{isGone})}))
    const summary=states.map(({name,state})=>`${name}${state?STATE_LABELS[state]:'缺少'}`).join('，')
    return <li key={shot.id} data-shot-id={shot.id} className={`cv-shot-row ${selected?'is-selected':''} ${drag?.id===shot.id?'is-dragging':''} ${drag?.over===index&&drag.id!==shot.id?'is-drop-target':''}`}
     draggable={!disabled&&rename?.id!==shot.id} onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',shot.id);setDrag({id:shot.id,over:null})}}
     onDragOver={event=>{if(!drag)return;event.preventDefault();if(drag.over!==index)setDrag({...drag,over:index})}} onDrop={event=>{event.preventDefault();drop(index)}} onDragEnd={()=>setDrag(null)}
     onContextMenu={event=>{event.preventDefault();if(!disabled)setMenu({id:shot.id,...menuPosition(event)})}}>
     <span className="cv-shot-grip" aria-hidden="true" title="拖动调整顺序"><GripVertical size={13}/></span>
     {rename?.id===shot.id?<><span className="cv-shot-number">{index+1}</span><input autoFocus className="cv-shot-rename" aria-label={`重命名镜头 ${index+1}`} placeholder={label} maxLength={SHOT_NAME_MAX} value={rename.name} onFocus={event=>event.target.select()} onChange={event=>setRename({...rename,name:event.target.value})} onBlur={commit}
       onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'){event.preventDefault();refocus.current={id:shot.id};commit()}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();refocus.current={id:shot.id};endRename()}}}/></>
     :<button type="button" className="cv-shot-main" aria-label={`定位镜头 ${index+1} ${label}`} aria-description={summary} title={`${label}\n${summary}`} onClick={()=>onLocate(shot)} onDoubleClick={()=>{if(!disabled)setRename({id:shot.id,name:shot.name})}}>
      <span className="cv-shot-number">{index+1}</span><ShotThumb nodes={nodes} isGone={isGone}/>
      <span className="cv-shot-text"><span className="cv-shot-name">{label}</span>
       <span className="cv-shot-states" aria-hidden="true">{states.map(({kind,Icon,name,state})=><span key={kind} className={`cv-shot-state is-${state||'none'}`} data-kind={kind} data-state={state||'none'} title={`${name}${state?STATE_LABELS[state]:'缺少'}`}><Icon size={12}/></span>)}</span></span>
     </button>}
     <span className="cv-shot-actions">
      <button type="button" className="btn btn-ghost btn-sm btn-icon" data-move="up" aria-label={`上移镜头 ${index+1}`} title="上移" disabled={disabled||index===0} onClick={()=>move(shot,index,-1)}><ArrowUp size={14} aria-hidden="true"/></button>
      <button type="button" className="btn btn-ghost btn-sm btn-icon" data-move="down" aria-label={`下移镜头 ${index+1}`} title="下移" disabled={disabled||index===shots.length-1} onClick={()=>move(shot,index,1)}><ArrowDown size={14} aria-hidden="true"/></button>
      <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={`镜头 ${index+1} 更多操作`} title="更多操作" aria-haspopup="menu" aria-expanded={menu?.id===shot.id} disabled={disabled} onClick={event=>setMenu(menu?.id===shot.id?null:{id:shot.id,...menuPosition(event)})}><MoreHorizontal size={14} aria-hidden="true"/></button>
     </span>
    </li>})}</ol>
  </>:<div className="cv-shot-empty"><p>把节点编成镜头后，画布上的编号、连播和导出都按这里的顺序，拖动节点不会打乱。</p><p>不使用镜头也不影响生成。</p></div>}
  <footer className="cv-panel-footer cv-shot-footer">
   {(proposal.shots.length>0||!shots.length)&&<button type="button" className={`btn btn-sm ${shots.length?'btn-secondary':'btn-primary'}`} disabled={disabled||!proposal.shots.length} title={proposalText} onClick={()=>onPropose(proposal)}>{shots.length?`为其余 ${proposal.shots.length} 个编号`:'按当前位置编号'}</button>}
   <button type="button" className="btn btn-secondary btn-sm" disabled={disabled||!joinable.length} title={joinable.length?'新镜头排在最后':'先在画布上选中图片、视频或音频节点'} onClick={()=>onCreate(joinable)}>{joinable.length>1?`将 ${joinable.length} 个选中节点设为镜头`:'将选中节点设为镜头'}</button>
  </footer>
  {menuShot&&<SidebarMenu label={`镜头 ${shots.indexOf(menuShot)+1} 操作`} className="cv-shot-menu" position={menu} maxWidth={240} onClose={()=>setMenu(null)}>
   <button role="menuitem" onClick={()=>renameFromMenu(menuShot)}>重命名镜头</button>
   <button role="menuitem" title="节点保留在画布上，只去掉编号" onClick={()=>dissolve(menuShot,shots.indexOf(menuShot))}>取消这个镜头（保留节点）</button>
  </SidebarMenu>}
 </div>
}
