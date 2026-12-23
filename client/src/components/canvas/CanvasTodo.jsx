import React,{useEffect,useState} from 'react'
import {Film,Image,Music} from 'lucide-react'
import {describeBucket,fetchCostLedger} from '../../lib/costLedger'
import {taskStatusLabel} from '../../lib/taskStatus'
import './canvasOverview.css'

const ICONS={image:Image,video:Film,audio:Music}
const SHOWN=6

export function TodoSection({id,title,nodes,noteOf,shotNumbers,onLocate}) {
 const [all,setAll]=useState(false)
 if(!nodes.length)return null
 const shown=all?nodes:nodes.slice(0,SHOWN),rest=nodes.length-shown.length
 return <section className="cv-prop-section cv-pf-section cv-todo" aria-labelledby={`cv-todo-${id}`} data-testid={`canvas-todo-${id}`} data-state={id}>
  <div className="cv-prop-section-head"><h3 id={`cv-todo-${id}`}>{title}<span className="cv-todo-count">{nodes.length}</span></h3></div>
  <ul className="cv-todo-list">{shown.map(node=>{const Icon=ICONS[node.type],note=noteOf?.(node);return <li key={node.id}><button type="button" className="cv-todo-item" title={`定位节点 ${node.title}`} onClick={()=>onLocate?.(node.id)}><Icon size={14} aria-hidden="true"/><span className="cv-todo-name">{shotNumbers?.has(node.id)&&<span className="cv-shot-no">{shotNumbers.get(node.id)} ·</span>}{node.title}</span>{note&&<span className="cv-todo-note">{note}</span>}</button></li>})}</ul>
  {rest>0&&<button type="button" className="btn btn-ghost btn-sm cv-todo-more" onClick={()=>setAll(true)}>显示其余 {rest} 个</button>}
 </section>
}

export const failureNote=(node,resultUnknown)=>resultUnknown||node.task?.status==='unknown'?'结果未知':'失败'
export const busyNote=node=>taskStatusLabel(node.task?.status)

// Finished tasks of this canvas from the existing cost ledger: an estimate, never the actual charge. It is read when
// the empty panel is shown and again when `refreshKey` changes; a failed read shows no amount instead of a zero.
export function CanvasCostRow({workflowId,refreshKey=''}) {
 const [state,setState]=useState({id:null,bucket:null,failed:false})
 useEffect(()=>{
  if(!workflowId)return undefined
  const controller=new AbortController()
  fetchCostLedger({workflowId},controller.signal)
   .then(data=>{if(!controller.signal.aborted)setState({id:workflowId,bucket:data?.totals?.billable||null,failed:!data?.totals})})
   .catch(()=>{if(!controller.signal.aborted)setState({id:workflowId,bucket:null,failed:true})})
  return ()=>controller.abort()
 },[workflowId,refreshKey])
 if(!workflowId)return null
 const current=state.id===workflowId?state:null,summary=current?.bucket?describeBucket(current.bucket):null
 const text=!current?'读取中…':current.failed?'暂时无法读取':summary.empty?'—':[summary.amount!=='—'&&summary.amount,summary.unknown].filter(Boolean).join(' · ')
 return <div data-testid="canvas-cost" title="已完成任务的估算合计，非实际扣费"><dt>已完成估算</dt><dd>{text}</dd></div>
}
