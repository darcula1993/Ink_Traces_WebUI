import React,{useEffect,useState} from 'react'
import {Music,Video,ImageIcon} from 'lucide-react'
import {AudioWaveformArt} from '../art/CanvasLibraryArt'
// Browsing a library never downloads original video/audio to manufacture a thumbnail.
// Image and video items render their server-generated 320px WebP thumbnail; if unavailable (e.g. 404), fall back to the icon.
const RETRY_DELAYS=[1000,2000,3000,5000,8000,13000,20000]
export default React.memo(function LibraryThumbnail({asset,thumbnail,compact=false}){
 const [failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0)
 useEffect(()=>{setFailed(false);setAttempt(0)},[thumbnail])
 // A Cupsy item without a local file: the server prepares its cover in the background and answers 202 until then.
 const retry=failed&&asset.slowThumbnail&&attempt<RETRY_DELAYS.length
 useEffect(()=>{if(!retry)return;const timer=setTimeout(()=>{setAttempt(n=>n+1);setFailed(false)},RETRY_DELAYS[attempt]);return()=>clearTimeout(timer)},[retry,attempt])
 if(thumbnail&&!failed)return <img src={attempt?`${thumbnail}?retry=${attempt}`:thumbnail} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>

 const Icon=asset.kind==='video'?Video:asset.kind==='image'?ImageIcon:Music
 if(compact)return <Icon size={22} aria-hidden="true"/>
 if(asset.kind==='audio')return <span className="ul-audio ul-audio-art" aria-label="音频素材"><AudioWaveformArt variant="card"/><small className="ul-audio-label">音频</small></span>
 return <span className="ul-audio" aria-label={asset.kind==='video'?'视频素材':'图片素材'}><Icon size={40} strokeWidth={1.4} aria-hidden="true"/><small>{asset.kind==='video'?'视频':'图片'}</small></span>
})
