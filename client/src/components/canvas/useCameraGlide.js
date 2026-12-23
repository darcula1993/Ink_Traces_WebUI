import {useLayoutEffect,useRef} from 'react'
import {motionReduced,play} from '../../lib/motion.js'
import {sameViewport} from './canvasGeometry'

const transform=view=>`translate(${view.x}px,${view.y}px) scale(${view.zoom})`
const grid=view=>({backgroundSize:`${24*view.zoom}px ${24*view.zoom}px`,backgroundPosition:`${view.x}px ${view.y}px`})

// UI-MOTION-20261223: camera moves that jump (fit, zoom presets, locate) glide instead. The document gets the new
// viewport at once — saving, the zoom label and hit testing never see a halfway value — and only the picture is
// carried over from the old view to the new one, without extra renders. Call glide() right before the edit; any
// gesture calls stop(), which shows the final view immediately. Repeated moves continue from what is on screen.
export default function useCameraGlide(rootRef,docRef) {
 const from=useRef(null),running=useRef([])
 const stop=()=>{for(const animation of running.current)animation?.cancel();running.current=[]}
 const shown=()=>{
  const world=rootRef.current?.querySelector('.cv-world')
  if(!world||!running.current.some(animation=>animation?.playState==='running'))return docRef.current.viewport
  const matrix=new DOMMatrix(getComputedStyle(world).transform);return{x:matrix.e,y:matrix.f,zoom:matrix.a}
 }
 const glide=(ms=340)=>{from.current=motionReduced()?null:{view:shown(),ms,at:performance.now()}}
 useLayoutEffect(()=>{
  const request=from.current,end=docRef.current.viewport,surface=rootRef.current;from.current=null
  // A request whose edit changed nothing must not animate a later, unrelated move.
  if(!request||performance.now()-request.at>150||!surface||sameViewport(request.view,end))return
  const start=request.view
  stop()
  const options={duration:request.ms,easing:'cubic-bezier(.3, 0, .1, 1)',fill:'none'}
  running.current=[
   play(surface.querySelector('.cv-world'),[{transform:transform(start)},{transform:transform(end)}],options),
   play(surface,[grid(start),grid(end)],options),
   // The toolbar is placed for the final view; it appears once the node gets there.
   play(surface.querySelector('.cv-node-toolbar'),[{opacity:0},{opacity:0,offset:.7},{opacity:1}],options),
  ]
 })
 useLayoutEffect(()=>stop,[])
 return {glide,stop}
}
