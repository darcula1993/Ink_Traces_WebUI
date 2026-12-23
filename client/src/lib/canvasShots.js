// CANVAS-SHOTS-20261223: the optional, ordered shot list of a canvas — document.shots = [{id, name, nodeIds}].
// The array order is the shot order and the number is the position (never stored). A node belongs to at most one
// shot; text nodes cannot join. A canvas without shots has no `shots` field at all and behaves as before.
import {mediaKind} from './canvasReferences.js'
import {cutText} from './text.js'
import {isFailureTaskStatus,isGeneratingTaskStatus} from './taskStatus.js'
import {nodeGeometry} from '../components/canvas/canvasGeometry.js'

export const SHOT_LIMIT=500
export const SHOT_NAME_MAX=100
const MEDIA=new Set(['image','video','audio'])

export const shotsOf=document=>Array.isArray(document?.shots)?document.shots:[]
const shotName=name=>cutText(String(name||'').trim(),SHOT_NAME_MAX)
export const canJoinShot=node=>!!node&&node.type!=='text'
// The field disappears with its last shot, so a canvas that stopped using shots is stored exactly as before.
export function withShots(document,shots){
 if(shots?.length)return shots===document.shots?document:{...document,shots}
 if(!('shots' in document))return document
 const {shots:_removed,...rest}=document
 return rest
}
/** Drops members that no longer exist (or cannot be in a shot) and shots left empty; same reference when nothing changed. */
export function cleanShots(document){
 if(!('shots' in document))return document
 const nodes=new Map(document.nodes.map(node=>[node.id,node])),taken=new Set()
 let changed=!Array.isArray(document.shots)
 const shots=shotsOf(document).map(shot=>{
  const nodeIds=shot.nodeIds.filter(id=>canJoinShot(nodes.get(id))&&!taken.has(id)&&taken.add(id))
  if(nodeIds.length===shot.nodeIds.length)return shot
  changed=true;return {...shot,nodeIds}
 }).filter(shot=>shot.nodeIds.length||!(changed=true))
 return changed||!shots.length?withShots(document,shots):document
}
/** nodeId → 1-based shot number. */
export function shotNumbers(shots){
 const numbers=new Map();(shots||[]).forEach((shot,index)=>shot.nodeIds.forEach(id=>numbers.set(id,index+1)));return numbers
}
export const shotOfNode=(document,nodeId)=>shotsOf(document).find(shot=>shot.nodeIds.includes(nodeId))||null

const KIND_ORDER={video:0,image:1,audio:2}
/** Members of a shot that exist, video → image → audio, then in the order they joined (same order as the export). */
export function shotNodes(shot,nodesById){
 return shot.nodeIds.map((id,index)=>({node:nodesById.get(id),index})).filter(item=>item.node)
  .sort((a,b)=>(KIND_ORDER[mediaKind(a.node)]??3)-(KIND_ORDER[mediaKind(b.node)]??3)||a.index-b.index).map(item=>item.node)
}
export function shotLabel(shot,nodesById){
 return shot.name?.trim()||shotNodes(shot,nodesById)[0]?.title||'未命名镜头'
}
/** The one clip a shot plays: its first finalized usable video, else its first usable video, else null. */
export function shotClip(shot,nodesById,isUsable){
 const usable=shotNodes(shot,nodesById).filter(isUsable)
 return usable.find(node=>node.finalized===true)||usable[0]||null
}
// done > busy > failed > empty: one good result is enough for the shot; null = the shot has no node of that kind.
export function shotKindState(shot,nodesById,kind,{isGone=()=>false}={}){
 const nodes=shotNodes(shot,nodesById).filter(node=>mediaKind(node)===kind)
 if(!nodes.length)return null
 if(nodes.some(node=>node.asset?.url&&!isGone(node.asset)))return 'done'
 if(nodes.some(node=>isGeneratingTaskStatus(node.task?.status)))return 'busy'
 if(nodes.some(node=>isFailureTaskStatus(node.task?.status)))return 'failed'
 return 'empty'
}

const boxOf=node=>{const {width,height}=nodeGeometry(node);return {left:node.x,top:node.y,height,bottom:node.y+height,width}}
/** Rows top to bottom, left to right inside a row. A node joins a row when it overlaps the row's first node by at
 * least half of the shorter height, so a small vertical nudge never moves a shot to another row. */
export function readingOrder(nodes){
 const items=nodes.map(node=>({node,box:boxOf(node)})).sort((a,b)=>a.box.top-b.box.top||a.box.left-b.box.left),rows=[]
 for(const item of items){
  const row=rows.find(({box})=>Math.min(box.bottom,item.box.bottom)-Math.max(box.top,item.box.top)>=Math.min(box.height,item.box.height)/2)
  if(row)row.items.push(item);else rows.push({box:item.box,items:[item]})
 }
 return rows.flatMap(row=>row.items.sort((a,b)=>a.box.left-b.box.left||a.box.top-b.box.top)).map(item=>item.node)
}
/**
 * Proposal for nodes that are in no shot yet; nothing is written here.
 * - every video generation node is a shot, and so is a video asset nothing uses;
 * - every image generation node without a downstream node is a shot (an image other nodes use is a reference);
 * - a shot takes along the pictures, sounds and clips used by nothing else, step by step upstream.
 * Returns {shots:[nodeIds], rest:[nodes left without a number]} in reading order.
 */
export function proposeShots(document){
 const numbered=shotNumbers(shotsOf(document)),nodes=document.nodes.filter(node=>canJoinShot(node)&&MEDIA.has(mediaKind(node)))
 const byId=new Map(nodes.map(node=>[node.id,node])),down=new Map(nodes.map(node=>[node.id,[]])),up=new Map(nodes.map(node=>[node.id,[]]))
 for(const edge of document.edges||[]){if(byId.has(edge.source)&&byId.has(edge.target)){down.get(edge.source).push(edge.target);up.get(edge.target).push(edge.source)}}
 const free=nodes.filter(node=>!numbered.has(node.id))
 const anchors=free.filter(node=>node.type==='video'||(node.type==='image'||node.type==='asset'&&mediaKind(node)==='video')&&!down.get(node.id).length)
 const taken=new Set(anchors.map(node=>node.id))
 const groups=readingOrder(anchors).map(anchor=>{
  const members=new Set([anchor.id]),queue=[anchor.id]
  while(queue.length)for(const id of up.get(queue.shift())){
   if(members.has(id)||taken.has(id)||numbered.has(id)||!down.get(id).every(target=>members.has(target)))continue
   members.add(id);queue.push(id)
  }
  members.forEach(id=>taken.add(id))
  return shotNodes({nodeIds:[...members]},byId).map(node=>node.id)
 })
 return {shots:groups,rest:free.filter(node=>!taken.has(node.id))}
}
export function applyProposal(document,proposal,uid){
 const added=proposal.shots.map(nodeIds=>({id:uid(),name:'',nodeIds}))
 if(shotsOf(document).length+added.length>SHOT_LIMIT)throw new Error(`一张画布最多 ${SHOT_LIMIT} 个镜头`)
 return cleanShots(withShots(document,[...shotsOf(document),...added]))
}

const without=(shots,ids)=>shots.map(shot=>shot.nodeIds.some(id=>ids.has(id))?{...shot,nodeIds:shot.nodeIds.filter(id=>!ids.has(id))}:shot)
const joinable=(document,ids)=>{const nodes=new Map(document.nodes.map(node=>[node.id,node]));return [...new Set(ids)].filter(id=>canJoinShot(nodes.get(id)))}
/** New last shot from these nodes; they leave the shots they were in. */
export function createShot(document,ids,id,name=''){
 const members=joinable(document,ids)
 if(!members.length)throw new Error('请选择图片、视频或音频节点')
 if(shotsOf(document).length>=SHOT_LIMIT)throw new Error(`一张画布最多 ${SHOT_LIMIT} 个镜头`)
 return cleanShots(withShots(document,[...without(shotsOf(document),new Set(members)),{id,name:shotName(name),nodeIds:members}]))
}
export function moveNodesToShot(document,ids,shotId){
 const target=shotsOf(document).find(shot=>shot.id===shotId)
 if(!target)throw new Error('镜头已不存在，请重新选择')
 const members=joinable(document,ids).filter(id=>!target.nodeIds.includes(id))
 if(!members.length)return document
 return cleanShots(withShots(document,without(shotsOf(document),new Set(members)).map(shot=>shot.id===shotId?{...shot,nodeIds:[...shot.nodeIds,...members]}:shot)))
}
export function removeNodesFromShots(document,ids){
 const set=new Set(ids)
 return shotsOf(document).some(shot=>shot.nodeIds.some(id=>set.has(id)))?cleanShots(withShots(document,without(shotsOf(document),set))):document
}
/** Moves one shot to a 0-based position. */
export function reorderShots(document,shotId,index){
 const shots=shotsOf(document),from=shots.findIndex(shot=>shot.id===shotId),to=Math.max(0,Math.min(shots.length-1,index))
 if(from<0||from===to)return document
 const next=shots.slice(),[moved]=next.splice(from,1);next.splice(to,0,moved)
 return withShots(document,next)
}
export function renameShot(document,shotId,name){
 const value=shotName(name)
 return shotsOf(document).some(shot=>shot.id===shotId&&shot.name!==value)?withShots(document,shotsOf(document).map(shot=>shot.id===shotId?{...shot,name:value}:shot)):document
}
/** Removes the shot and keeps its nodes. */
export const dissolveShot=(document,shotId)=>withShots(document,shotsOf(document).filter(shot=>shot.id!==shotId))
/** A node just added downstream of a picture or sound joins that node's shot; a clip that follows a clip does not. */
export function joinSourceShot(document,sourceId,nodeId){
 const shot=shotOfNode(document,sourceId),source=document.nodes.find(node=>node.id===sourceId)
 return shot&&source&&MEDIA.has(mediaKind(source))&&mediaKind(source)!=='video'?moveNodesToShot(document,[nodeId],shot.id):document
}
/** Playlist of the preview: one entry per shot with a clip, then clips outside every shot (off by default). */
export function shotPlaylist(shots,nodes,isUsable){
 const byId=new Map(nodes.map(node=>[node.id,node])),numbers=shotNumbers(shots)
 const entries=shots.map((shot,index)=>({number:index+1,shot,node:shotClip(shot,byId,isUsable)}))
 return {
  clips:entries.filter(entry=>entry.node),missing:entries.filter(entry=>!entry.node).map(entry=>entry.number),
  extra:readingOrder(nodes.filter(node=>!numbers.has(node.id)&&isUsable(node))),
 }
}
