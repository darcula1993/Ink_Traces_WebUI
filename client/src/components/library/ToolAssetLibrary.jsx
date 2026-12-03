import React,{useState} from 'react'
import UnifiedAssetLibrary from './UnifiedAssetLibrary'
import CupsyLibrary from './CupsyLibrary'
import {normalizeLibrarySource} from './librarySources'
// embedded (MOB-M1-SHELL-20261203): the library is the shell 「素材」 page itself, not a dialog; closing the Cupsy
// remote view returns to the local library instead of closing the page.
export default function ToolAssetLibrary({onClose,onApply,onRemoteApply,remote=true,initialSource='local',embedded=false,...props}){
 const [source,setSource]=useState(()=>normalizeLibrarySource(initialSource)),[showRemote,setShowRemote]=useState(false)
 return showRemote?<CupsyLibrary {...props} onApply={onRemoteApply||onApply} onClose={embedded?()=>setShowRemote(false):onClose} onLocal={value=>{setSource(normalizeLibrarySource(value));setShowRemote(false)}}/>:<UnifiedAssetLibrary {...props} embedded={embedded} initialSource={source} onApply={onApply} onClose={onClose} onRemote={remote?()=>setShowRemote(true):undefined}/>
}
