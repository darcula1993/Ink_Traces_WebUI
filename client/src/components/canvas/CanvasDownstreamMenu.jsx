import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
// UI-W1-CANVAS-20261203 #3 (user 12-03, interaction I-10): dropping an output-port drag on empty canvas offers a new
// downstream node; choosing one creates it at the drop point and connects it as reference 1. Only the node and the
// edge are created — nothing runs. Types that cannot take this output (or are over the model limit) are disabled
// with the reason.
export default function CanvasDownstreamMenu({position,bounds,sourceTitle,options,onCreate,onClose,onDismiss}) {
 const ref=useRef(null),[size,setSize]=useState({width:220,height:150})
 useLayoutEffect(()=>{const rect=ref.current.getBoundingClientRect();setSize({width:rect.width,height:rect.height});ref.current.querySelector('button:not(:disabled)')?.focus({preventScroll:true})},[])
 useEffect(()=>{const dismiss=e=>{if(!ref.current?.contains(e.target))onDismiss()};document.addEventListener('pointerdown',dismiss);return()=>document.removeEventListener('pointerdown',dismiss)},[onDismiss])
 function keydown(e){e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onClose();return}const items=[...ref.current.querySelectorAll('button:not(:disabled)')],i=items.indexOf(document.activeElement);if(!items.length)return;if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();items[e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()}if(e.key==='Tab'){e.preventDefault();items[(i+(e.shiftKey?-1:1)+items.length)%items.length]?.focus()}}
 return <div ref={ref} role="menu" aria-label={`从“${sourceTitle}”新建下游节点`} className="cv-context-menu cv-downstream-menu" data-testid="downstream-menu" style={{left:Math.max(8,Math.min(position.x,bounds.width-size.width-8)),top:Math.max(8,Math.min(position.y,bounds.height-size.height-8))}} onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()} onKeyDown={keydown}>
  <div className="cv-downstream-menu-title" aria-hidden="true">新建下游节点（接入为参考 1，不自动生成）</div>
  {options.map(option=><button key={option.type} type="button" role="menuitem" disabled={!!option.reason} title={option.reason||`新建${option.label}并接入“${sourceTitle}”的结果`} aria-description={option.reason||undefined} onClick={()=>onCreate(option.type)}>{option.label}{option.reason&&<small className="cv-menu-note">{option.reason}</small>}</button>)}
 </div>
}
