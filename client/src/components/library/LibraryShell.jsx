import React,{useEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import useViewportMode from '../../lib/useViewportMode'
import './library.css'
import './mobileLibrary.css'
import {X} from 'lucide-react'
import {closeTopLibraryLayer} from './libraryLayers'
export default function LibraryShell({title='素材库',navigation,mobileNav=null,children,footer,footerClassName='',mobileBrowseIdle=false,onClose,busy=false,hidden=false,embedded=false}){
 const {isMobile}=useViewportMode()
 const ref=useRef(null),last=useRef(null)
 useEffect(()=>{const previous=document.activeElement,guard=e=>{if(['historyUndo','historyRedo'].includes(e.inputType)&&!ref.current?.contains(e.target))e.preventDefault()};document.addEventListener('beforeinput',guard,true);if(!embedded)ref.current?.focus({preventScroll:true});return()=>{document.removeEventListener('beforeinput',guard,true);if(previous?.isConnected)previous.focus({preventScroll:true})}},[])
 // LIBRARY-OPS-FIX E2: when a sub-dialog closes (or the focused item is removed by a reload) focus must not stay on
 // <body>, or Escape could no longer close the library: return to the last focused control, else the library itself.
 useEffect(()=>{if(hidden)return;const active=document.activeElement;if(active&&active!==document.body)return;const t=last.current,usable=t?.isConnected&&ref.current?.contains(t)&&!t.disabled&&!t.closest('[inert]')&&t.getClientRects().length;if(embedded&&!usable)return;(usable?t:ref.current)?.focus({preventScroll:true})})
 function keys(e){if(e.defaultPrevented)return;e.stopPropagation();if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();return}if(e.key==='Escape'){if(embedded){if(closeTopLibraryLayer(ref.current))e.preventDefault();return}e.preventDefault();if(closeTopLibraryLayer(ref.current))return;if(!busy)onClose()}if(embedded)return;if(e.key==='Tab'){const items=[...ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'));if(!items.length){e.preventDefault();ref.current.focus()}else if(e.shiftKey&&[ref.current,items[0]].includes(document.activeElement)){e.preventDefault();items.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus()}}}
 // MOB-M1-SHELL-20261203: embedded = the shell 「素材」 page (phone/tablet). Same library, mounted inline in the
 // content area (no overlay, no close button, no focus trap); on phones the header holds only the source segments.
 const section=<section ref={ref} className={`ul-library${embedded?' is-embedded':''}`} data-viewport-mode={isMobile?'mobile':undefined} data-mobile-browse-idle={isMobile&&mobileBrowseIdle?'true':undefined} role={embedded?'region':'dialog'} aria-modal={embedded?undefined:'true'} aria-label={title} tabIndex={-1} inert={hidden?'':undefined} aria-hidden={hidden||undefined} onKeyDown={keys} onFocus={e=>{if(e.target!==ref.current)last.current=e.target}}>{isMobile?(<><header className={`ul-mobile-header${embedded?' is-embedded':''}`} data-testid="mobile-library-header">{!embedded&&<div className="ul-mobile-head-row"><h2>{title}</h2><button className="btn btn-icon ul-close" aria-label="关闭素材库" title="关闭素材库" disabled={busy} onClick={onClose}><X size={20}/></button></div>}{mobileNav&&<div className="ul-mobile-source-bar" role="navigation" aria-label="素材来源">{mobileNav}</div>}</header>{!mobileNav&&navigation&&<aside className="ul-nav ul-nav-fallback"><h2>素材库</h2>{navigation}</aside>}</>):<aside className="ul-nav"><h2>素材库</h2>{navigation}</aside>}<main className="ul-main">{!isMobile&&!embedded&&<button className="btn btn-icon ul-close" aria-label="关闭素材库" title="关闭素材库" disabled={busy} onClick={onClose}><X size={20}/></button>}{children}{footer&&<footer className={`ul-footer${footerClassName?` ${footerClassName}`:''}`}>{footer}</footer>}</main></section>
 // The inline wrapper keeps the class of the overlay so the phone/tablet library styles (scoped to .ul-overlay) apply.
 if(embedded)return <div className="ul-overlay is-embedded" data-testid="library-page">{section}</div>
 return createPortal(<div className="ul-overlay" onPointerDown={e=>{e.stopPropagation();if(e.target===e.currentTarget){e.preventDefault();ref.current?.focus()}}}>{section}</div>,document.body)
}
