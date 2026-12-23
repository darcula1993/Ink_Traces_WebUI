import React,{useEffect,useRef} from 'react'
import BottomSheet from '../ui/BottomSheet'
import useViewportMode from '../../lib/useViewportMode'

export default function CanvasNodeMenu({position,bounds,busy,isAsset=false,asSheet:asSheetProp=false,nodeTitle='',deleteDisabled=false,deleteCount=1,onPreview,previewReason='节点还没有可预览的内容',onSplitVideo,onCopy,onCopyToClipboard,onDelete,onReplace,onReplaceFromLibrary,onExtendVideo,onEditVideo,onCaptureTail,onCaptureCurrent,captureCurrentNote,onDecomposeLayer,onAddToCharacter,onRevealInLibrary,downstream=[],onAddDownstream,onMoveToFolder,onHistory,versionCount=0,liveVersionCount=0,onMoveAllVersions,onCreateShot,onMoveToShot,onLeaveShot,shotNodeCount=1,onClose}) {
 // NODE-TOOLBAR-VERSIONS-20261118: 历史版本… (any node with >1 version, incl. audio) and 全部 N 个版本移动到文件夹 moved
 // here from the properties panel's removed 版本 section.
 const ref=useRef(null)
 // UI-W1-MOBILE-20261203 (#19): touch tablets (pointer: coarse, 768-1024) also get the bottom-sheet menu
 // (44px rows, danger colour) instead of the 28px desktop popover far from the finger.
 const {isTablet,isCoarsePointer}=useViewportMode()
 const asSheet=asSheetProp||(isTablet&&isCoarsePointer)
 useEffect(()=>{
  if(asSheet)return undefined
  ref.current?.querySelector('button:not(:disabled)')?.focus()
  const dismiss=e=>{if(!ref.current?.contains(e.target))onClose()}
  document.addEventListener('pointerdown',dismiss)
  return()=>document.removeEventListener('pointerdown',dismiss)
 },[asSheet])

 // UI-W1-MOBILE-20261203 (#18): the touch sheet spells out the two copy actions; desktop wording unchanged.
 const itemClass=asSheet?'cv-mobile-action-row':undefined
 const dangerClass=asSheet?'cv-mobile-action-row is-danger':undefined

 const menuItems=<>
  <button type="button" role="menuitem" className={itemClass} disabled={!onPreview} title={onPreview?'在浮窗中查看当前结果':previewReason} aria-description={onPreview?undefined:previewReason} onClick={onPreview||undefined}>预览{!onPreview&&<small className="cv-menu-note">{previewReason}</small>}</button>
  {onSplitVideo&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="按时间轴或时长分割视频素材" onClick={onSplitVideo}>视频分割</button>}
  {onExtendVideo&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="基于当前视频创建已连线的下游延长节点（不自动生成）" onClick={onExtendVideo}>延长此视频</button>}
  {onEditVideo&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="基于当前视频创建已连线的下游编辑节点（不自动生成）" onClick={onEditVideo}>编辑此视频</button>}
  {onCaptureTail&&<>
   <button type="button" role="menuitem" className={itemClass} disabled={busy} title="截取视频最后一帧，存为右侧的图片素材节点" onClick={onCaptureTail}>截取尾帧</button>
   <button type="button" role="menuitem" className={itemClass} disabled={busy} title={captureCurrentNote} aria-description={captureCurrentNote} onClick={onCaptureCurrent}>截取当前帧<small className="cv-menu-note">{captureCurrentNote}</small></button>
  </>}
  {/* UI-W1-CANVAS-20261203 #3: new node to the right, connected as reference 1; never runs a generation. */}
  {onAddDownstream&&downstream.map(item=><button key={`downstream-${item.type}`} type="button" role="menuitem" className={itemClass} disabled={busy} title={`在右侧新建${item.label}，并把当前结果接入为参考 1（不自动生成）`} onClick={()=>onAddDownstream(item.type)}>添加下游{item.label}</button>)}
  {onDecomposeLayer&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="切换到图层工作台并载入此图作为源图（不自动分解）" onClick={onDecomposeLayer}>在图层中分解</button>}
  {onHistory&&<button type="button" role="menuitem" className={itemClass} disabled={busy} aria-haspopup="dialog" title="查看并切换保留的版本" onClick={onHistory}>历史版本（{versionCount}）</button>}
  {onAddToCharacter&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="把这张图片复制为角色卡参考图" onClick={onAddToCharacter}>加入角色卡</button>}
  {onRevealInLibrary&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="在左侧素材库中定位这个素材" onClick={onRevealInLibrary}>在素材库中显示</button>}
  {onMoveToFolder&&<button type="button" role="menuitem" className={itemClass} disabled={busy} aria-haspopup="dialog" title={isAsset?'素材已在本地素材库中，只改变它所在的文件夹（生成历史中的结果会复制）':'把结果复制到素材库中的其他文件夹；原结果留在生成历史并随任务删除，复制出的不受影响'} onClick={onMoveToFolder}>{isAsset?'移动到文件夹':'复制到文件夹'}</button>}
  {onMoveAllVersions&&<button type="button" role="menuitem" className={itemClass} disabled={busy} aria-haspopup="dialog" title={isAsset?'把全部保留版本移动到同一个文件夹':'把全部保留版本复制到同一个文件夹'} onClick={onMoveAllVersions}>全部 {liveVersionCount} 个版本{isAsset?'移动':'复制'}到文件夹</button>}
  {onCopyToClipboard&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="复制到剪贴板，可在当前或其他画布粘贴" onClick={onCopyToClipboard}>{asSheet?'复制到剪贴板':'复制'}</button>}
  <button type="button" role="menuitem" className={itemClass} disabled={busy} title={asSheet?'在画布上创建这个节点的副本':undefined} onClick={onCopy}>{asSheet?'创建副本':'复制节点'}</button>
  {/* CANVAS-SHOTS-20261223: numbering only; the nodes, their links and results stay as they are. */}
  {onCreateShot&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="新镜头排在最后，可在左侧「镜头」列表里改顺序" onClick={onCreateShot}>{shotNodeCount>1?`将 ${shotNodeCount} 个节点设为一个镜头`:'设为一个镜头'}</button>}
  {onMoveToShot&&<button type="button" role="menuitem" className={itemClass} disabled={busy} aria-haspopup="dialog" onClick={onMoveToShot}>移入镜头…</button>}
  {onLeaveShot&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="只去掉编号，节点保留在画布上" onClick={onLeaveShot}>移出镜头</button>}
  {isAsset&&<button type="button" role="menuitem" className={itemClass} disabled={busy} title="上传本地文件替换" onClick={onReplace}>替换节点素材</button>}
  {isAsset&&onReplaceFromLibrary&&<button type="button" role="menuitem" className={itemClass} disabled={busy} aria-haspopup="dialog" title="从素材库选择同类型素材替换" onClick={onReplaceFromLibrary}>从素材库替换</button>}
  <button type="button" role="menuitem" className={dangerClass} disabled={busy||deleteDisabled} title={deleteDisabled?'请先完成或核查生成任务':undefined} onClick={onDelete}>{deleteCount>1?`删除所选 ${deleteCount} 个节点`:'删除节点'}</button>
 </>

 if(asSheet){
  return <BottomSheet
   open
   onClose={onClose}
   title={nodeTitle||(isAsset?'素材节点操作':'生成节点操作')}
   subtitle={isAsset?'素材节点操作':'生成节点操作'}
   ariaLabel={isAsset?'素材节点操作':'生成节点操作'}
   testId="mobile-node-menu-sheet"
   height="auto"
   className="canvas-studio cv-mobile-sheet"
  >
   <div role="menu" aria-label={isAsset?'素材节点操作':'生成节点操作'} className="cv-mobile-action-list">
    {menuItems}
   </div>
  </BottomSheet>
 }

 return <div ref={ref} role="menu" aria-label={isAsset?'素材节点操作':'生成节点操作'} className="cv-context-menu" style={{left:Math.max(8,Math.min(position.x,bounds.width-228)),top:Math.max(8,Math.min(position.y,bounds.height-(onCaptureTail?268:172)-(onSplitVideo?36:0)-(onExtendVideo?36:0)-(onEditVideo?36:0)-(onDecomposeLayer?40:0)-(onAddToCharacter?40:0)-(onMoveToFolder?80:0)-(onReplaceFromLibrary?40:0)-(onHistory?40:0)-(onMoveAllVersions?40:0)-(onCopyToClipboard?36:0)-[onCreateShot,onMoveToShot,onLeaveShot].filter(Boolean).length*36))}} onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onClose()}if(['ArrowDown','ArrowUp','Tab'].includes(e.key)){e.preventDefault();const items=[...ref.current.querySelectorAll('button:not(:disabled)')],i=items.indexOf(document.activeElement);items[(i+(e.key==='ArrowUp'||e.shiftKey?-1:1)+items.length)%items.length]?.focus()}}}>{menuItems}</div>
}
