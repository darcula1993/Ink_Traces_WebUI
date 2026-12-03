import {resolveNodeInputs} from './canvasReferences.js'
import {nodeGeometry} from '../components/canvas/canvasGeometry.js'
import {cleanGroups,groupBounds,nextNodeGroupTitle} from './canvasGroups.js'
// Group layout never changes reference edges. Shared/generation sources remain live external references.
// `only` (Set of video ids, optional): limit the pass to those videos (UI-W1: a keyframe group's own 上传/素材库 slot).
export function syncKeyframeGroups(before,document,uid,only=null){
 let next=cleanGroups(document)
 for(const video of document.nodes.filter(node=>node.type==='video'&&(!only||only.has(node.id)))){
  let group=next.groups?.find(item=>item.keyframeNodeId===video.id)
  if(video.params?.video_mode!=='keyframe'){if(group)next={...next,groups:next.groups.map(item=>item.id===group.id?(({keyframeNodeId,...plain})=>plain)(item):item)};continue}
  const old=before.nodes.find(node=>node.id===video.id),inputs=resolveNodeInputs(video,next.nodes,next.edges).assets
  const addedSource=next.edges.some(edge=>edge.target===video.id&&!before.edges.some(previous=>previous.target===video.id&&previous.source===edge.source))
  const addedDirect=(video.referenceAssets||[]).some(asset=>!(old?.referenceAssets||[]).some(previous=>previous.id===asset.id))
  const changed=old&&(old.params?.video_mode!=='keyframe'||addedSource||addedDirect)
  if(!group&&!changed)continue
  if(!group){const existing=next.groups?.find(item=>item.nodeIds.includes(video.id)&&item.nodeIds.every(id=>id===video.id||next.nodes.find(node=>node.id===id)?.type==='asset'));group=existing?{...existing,keyframeNodeId:video.id}:{id:uid(),title:nextNodeGroupTitle(next.groups),nodeIds:[video.id],keyframeNodeId:video.id}}
  const fresh=!(next.groups||[]).some(item=>item.id===group.id),members=[video.id];let nodes=[...next.nodes]
  let nextSourceY=video.y
  for(const asset of inputs.filter(asset=>asset.kind==='image')){
   const source=nodes.find(node=>node.type==='asset'&&node.asset?.id===asset.id&&next.edges.some(edge=>edge.source===node.id&&edge.target===video.id)&&(!(next.groups||[]).some(item=>item.id!==group.id&&item.nodeIds.includes(node.id)))&&!next.edges.some(edge=>edge.source===node.id&&edge.target!==video.id))
   if(!source)continue
   members.push(source.id)
   const sourceHeight=nodeGeometry(source).height
   if(!group.nodeIds.includes(source.id))nodes=nodes.map(node=>node.id===source.id?{...node,x:Math.max(-1e6,video.x-350),y:Math.min(1e6,nextSourceY)}:node)
   nextSourceY+=Math.max(280,sourceHeight+24)
  }
  const updated={...group,nodeIds:members},groups=(next.groups||[]).filter(item=>item.id!==group.id).map(item=>({...item,nodeIds:item.nodeIds.filter(id=>!members.includes(id))})).filter(item=>item.nodeIds.length)
  if(groups.length>=500)throw new Error('首尾帧节点组超出500组上限')
  if(JSON.stringify(next.groups?.find(item=>item.id===group.id))===JSON.stringify(updated)&&nodes.every((node,index)=>node===next.nodes[index]))continue
  if(fresh){
   const bounds=groupBounds(updated,nodes),unrelated=nodes.filter(node=>!members.includes(node.id))
   const obstacles=[
    ...unrelated.map(node=>({x:node.x,y:node.y,...nodeGeometry(node)})),
    ...groups.map(item=>groupBounds(item,nodes)).filter(Boolean),
   ]
   if(obstacles.some(rect=>rect.x<bounds.x+bounds.width&&rect.x+rect.width>bounds.x&&rect.y<bounds.y+bounds.height&&rect.y+rect.height>bounds.y)){
    const dx=Math.max(...obstacles.map(rect=>rect.x+rect.width))+80-bounds.x
    if(nodes.some(node=>members.includes(node.id)&&Math.abs(node.x+dx)>1e6))throw new Error('首尾帧节点组布局超出坐标范围，请先整理画布')
    nodes=nodes.map(node=>members.includes(node.id)?{...node,x:node.x+dx}:node)
   }
  }
  next={...next,nodes,groups:[...groups,updated]}
 }
 return next
}
// UI-W1-CANVAS-20261203 #5 (user 12-03): edits no longer build or extend keyframe groups (syncKeyframeGroups is only
// the explicit 整理首尾帧组 action). A video that leaves keyframe mode still turns its dedicated group into a plain
// group (marker only; members and positions untouched), as before.
export function releaseKeyframeGroups(document){
 if(!document.groups?.some(group=>group.keyframeNodeId))return document
 let changed=false
 const groups=document.groups.map(group=>{
  if(!group.keyframeNodeId)return group
  const owner=document.nodes.find(node=>node.id===group.keyframeNodeId)
  if(owner&&owner.type==='video'&&owner.params?.video_mode==='keyframe')return group
  if(!owner)return group
  changed=true;const {keyframeNodeId,...plain}=group;return plain
 })
 return changed?{...document,groups}:document
}
