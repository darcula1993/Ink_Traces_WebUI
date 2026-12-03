import {useEffect,useRef} from 'react'
// UI-W1-LIBRARY-20261203 (I-05): Esc closes only the topmost open layer (popover / item menu) of the library. Open layers
// register here; LibraryShell asks for the newest layer inside its own dialog before it would close the whole library,
// so Esc pressed while focus sits elsewhere in the dialog (e.g. after a click on popover text) never drops the library.
const stack=[]
export function pushLibraryLayer(entry){stack.push(entry);return()=>{const i=stack.indexOf(entry);if(i>=0)stack.splice(i,1)}}
// Closes the newest registered layer inside container; returns true when one was closed.
export function closeTopLibraryLayer(container){for(let i=stack.length-1;i>=0;i--){const {node,close}=stack[i],el=node?.current;if(!el?.isConnected||container&&!container.contains(el))continue;close();return true}return false}
export function useLibraryLayer(open,nodeRef,close){
 const closeRef=useRef(close);closeRef.current=close
 useEffect(()=>{if(!open)return;return pushLibraryLayer({node:nodeRef,close:()=>closeRef.current()})},[open,nodeRef])
}
