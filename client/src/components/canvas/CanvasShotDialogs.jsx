import React from 'react'
import ConfirmDialog from '../ui/ConfirmDialog'
import {shotLabel} from '../../lib/canvasShots'
import './canvasShots.css'

const SHOWN_REST=8
/** 「按当前位置编号」 preview: nothing is written until it is confirmed. */
export function ShotProposalDialog({document,proposal,onConfirm,onClose}) {
 const nodes=new Map(document.nodes.map(node=>[node.id,node])),start=document.shots?.length||0,rest=proposal.rest.map(node=>node.title||'未命名')
 return <ConfirmDialog className="canvas-studio-confirm cv-shot-dialog" title={start?`为其余 ${proposal.shots.length} 个镜头编号`:`按当前位置编为 ${proposal.shots.length} 个镜头`} confirmLabel={`创建 ${proposal.shots.length} 个镜头`} onConfirm={onConfirm} onClose={onClose}>
  <p>从上到下、从左到右排列{start?`，接在镜头 ${start} 之后`:''}。之后可在「镜头」列表里改顺序，也可撤销。不会生成任何内容。</p>
  <ol className="cv-shot-preview" data-testid="shot-proposal">{proposal.shots.map((nodeIds,index)=><li key={nodeIds[0]}><span className="cv-shot-number">{start+index+1}</span><span>{nodeIds.map(id=>nodes.get(id)?.title||'未命名').join('、')}</span></li>)}</ol>
  {rest.length>0&&<p className="cv-shot-rest" data-testid="shot-proposal-rest">不编号：{rest.slice(0,SHOWN_REST).join('、')}{rest.length>SHOWN_REST?` 等 ${rest.length} 个`:''}</p>}
 </ConfirmDialog>
}
/** 「移入镜头…」: pick one shot; choosing it applies at once. */
export function ShotPickDialog({document,nodeIds,onPick,onClose}) {
 const nodes=new Map(document.nodes.map(node=>[node.id,node]))
 return <ConfirmDialog className="canvas-studio-confirm cv-shot-dialog is-pick" title={nodeIds.length>1?`将 ${nodeIds.length} 个节点移入镜头`:`将“${nodes.get(nodeIds[0])?.title||'节点'}”移入镜头`} confirmLabel="关闭" cancelLabel="取消" onConfirm={onClose} onClose={onClose}>
  <ul className="cv-shot-pick">{(document.shots||[]).map((shot,index)=>{const inside=nodeIds.every(id=>shot.nodeIds.includes(id));return <li key={shot.id}><button type="button" className="btn btn-ghost" disabled={inside} onClick={()=>onPick(shot.id)}><span className="cv-shot-number">{index+1}</span><span className="cv-shot-name">{shotLabel(shot,nodes)}</span>{inside&&<small>已在此镜头</small>}</button></li>})}</ul>
 </ConfirmDialog>
}
