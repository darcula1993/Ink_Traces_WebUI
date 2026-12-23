import React,{useEffect,useMemo,useRef,useState} from 'react'
import {nodeGeometry,nodeMediaKind} from './canvasGeometry'
import {crowdedSources,isQuietEdge} from '../../lib/canvasOverview'
import {play} from '../../lib/motion.js'
import {useArrivals} from '../../lib/useArrivals.js'

const curve=(x1,y1,x2,y2,min)=>{const bend=Math.max(min,Math.abs(x2-x1)/2);return `M ${x1} ${y1} C ${x1+bend} ${y1}, ${x2-bend} ${y2}, ${x2} ${y2}`}
const sourcePoint=node=>{const geometry=nodeGeometry(node);return [node.x+geometry.width,node.y+geometry.portY]}

// CANVAS-OVERVIEW-20261222: connections of a source that feeds 3 or more nodes are drawn quietly until one of
// their ends is selected or hovered. Hover lives here so that moving the pointer never re-renders the studio.
export default function CanvasEdges({nodes,edges,portMap,selectedEdge,selectedIds,portDrag,onEdgePointerDown,scope=null}) {
 const root=useRef(null),[hovered,setHovered]=useState(null)
 const byId=useMemo(()=>new Map(nodes.map(node=>[node.id,node])),[nodes])
 const crowded=useMemo(()=>crowdedSources(edges),[edges])
 const hasCrowded=crowded.size>0
 useEffect(()=>{
  const surface=root.current?.closest('.cv-surface')
  if(!surface||!hasCrowded){setHovered(null);return undefined}
  const over=event=>{if(event.pointerType==='touch')return;setHovered(event.target.closest?.('.cv-node[data-node-id]')?.dataset.nodeId||null)}
  const leave=()=>setHovered(null)
  surface.addEventListener('pointerover',over);surface.addEventListener('pointerleave',leave)
  return ()=>{surface.removeEventListener('pointerover',over);surface.removeEventListener('pointerleave',leave)}
 },[hasCrowded])
 // A new connection is drawn from its source to its target.
 const edgeIds=useMemo(()=>edges.map(edge=>edge.id),[edges])
 useArrivals(scope,edgeIds,id=>{
  const path=root.current?.querySelector(`g[data-edge-id="${CSS.escape(id)}"] > .cv-edge`),length=path?.getTotalLength?.()
  if(length)play(path,[{strokeDasharray:length,strokeDashoffset:length},{strokeDasharray:length,strokeDashoffset:0}],{duration:420,easing:'cubic-bezier(.4,0,.2,1)'})
 })
 const active=new Set(selectedIds);if(hovered)active.add(hovered)
 const dragSource=portDrag&&byId.get(portDrag.source)
 return <svg ref={root} className="cv-connections">
  {edges.map(edge=>{
   const source=byId.get(edge.source),target=byId.get(edge.target)
   if(!source||!target)return null
   const [x1,y1]=sourcePoint(source),y2=target.y+(portMap.get(target.id)?.layout.edgeY.get(edge.id)??nodeGeometry(target).portY),path=curve(x1,y1,target.x,y2,80)
   const selected=selectedEdge===edge.id,quiet=!selected&&isQuietEdge(edge,crowded,active)
   return <g key={edge.id} className={quiet?'is-quiet':undefined} data-edge-id={edge.id} data-kind={nodeMediaKind(source)||undefined}><path className={`cv-edge ${selected?'selected':''}`} d={path}/><path className="cv-edge-flow" d={path} pathLength="100" aria-hidden="true"/><path className="cv-edge-hit" d={path} onPointerDown={event=>onEdgePointerDown(event,edge.id)}/></g>
  })}
  {dragSource&&<path className="cv-edge cv-edge-preview" data-testid="connection-preview" data-kind={nodeMediaKind(dragSource)||undefined} d={curve(...sourcePoint(dragSource),portDrag.point.x,portDrag.point.y,60)} aria-hidden="true"/>}
 </svg>
}
