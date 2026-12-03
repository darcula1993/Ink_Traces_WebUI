import React,{useState} from 'react'
import {MousePointer2,Hand,Image,Film,Music,Undo2,Redo2,Maximize2,MoreHorizontal,ZoomIn,ZoomOut,LayoutGrid,Map as MapIcon,Layers,Upload,CircleHelp} from 'lucide-react'
import SidebarMenu from './SidebarMenu'

const ADD_TYPES=[['image',Image,'图像生成'],['video',Film,'视频生成'],['audio',Music,'音频生成']]
const MENU_ROW=44

// MOB-M3-TABLET-CANVAS-20261203 (scheme A §4.1/§5): tablet bottom tool dock — one centred 44px-button bar
// (选择 · 平移 | 加图像 · 视频 · 音频 | 撤销 · 重做 | 适应 · 缩放% · 更多). Less frequent viewport/edit tools
// (放大/缩小、整理画布、小地图、模板、导入素材、快捷键) live in the 「更多」 menu, so nothing from the desktop
// dock is lost. Class names keep `.cv-bottom-dock` / `.cv-tools` so the canvas pointer guards still exclude it.
export default function CanvasTabletDock({tool,onTool,onAdd,zoom=1,canUndo=false,canRedo=false,undoDescription='',redoDescription='',onUndo,onRedo,onFit,fitDisabled=false,onZoomIn,onZoomOut,onOrganize,organizeDisabled=false,minimapOpen=false,onToggleMinimap,onTemplates,templatesDisabled=false,onImport,onShortcuts,minimap=null}) {
 const [menu,setMenu]=useState(null)
 const percent=Math.round(zoom*100)
 const items=[
  ['zoom-in','放大画布',ZoomIn,onZoomIn,false],
  ['zoom-out','缩小画布',ZoomOut,onZoomOut,false],
  ['organize','整理画布',LayoutGrid,onOrganize,organizeDisabled],
  ['minimap',minimapOpen?'隐藏小地图':'显示小地图',MapIcon,()=>onToggleMinimap?.(!minimapOpen),false],
  ['templates','从模板添加',Layers,onTemplates,templatesDisabled],
  ['import','导入素材',Upload,onImport,false],
  ['shortcuts','快捷键帮助',CircleHelp,onShortcuts,false],
 ]
 const openMenu=event=>{
  if(menu){setMenu(null);return}
  const rect=event.currentTarget.getBoundingClientRect(),height=items.length*MENU_ROW+16
  setMenu({x:rect.right-224,y:rect.top-8-height})
 }
 const run=action=>{setMenu(null);action?.()}
 return <div className="cv-bottom-dock cv-tablet-dock" data-testid="tablet-canvas-dock">
  {minimapOpen&&minimap&&<div className="cv-tablet-minimap" onPointerDown={e=>e.stopPropagation()}>{minimap}</div>}
  <div className="cv-tools cv-tablet-dock-bar" role="toolbar" aria-label="画布工具" onPointerDown={e=>e.stopPropagation()}>
   <button type="button" title="选择节点（拖动空白处框选）" aria-label="选择工具" aria-pressed={tool==='select'} onClick={()=>onTool?.('select')}><MousePointer2 size={20} aria-hidden="true"/></button>
   <button type="button" title="平移画布" aria-label="平移工具" aria-pressed={tool==='pan'} onClick={()=>onTool?.('pan')}><Hand size={20} aria-hidden="true"/></button>
   <span className="cv-tablet-dock-sep" aria-hidden="true"/>
   {ADD_TYPES.map(([type,Icon,label])=><button key={type} type="button" title={`添加${label}节点（选中一个有结果的节点时放在其右侧并接为参考 1，不自动生成）`} aria-label={`添加${label}节点`} onClick={()=>onAdd?.(type)}><Icon size={20} aria-hidden="true"/></button>)}
   <span className="cv-tablet-dock-sep" aria-hidden="true"/>
   <button type="button" aria-label="撤销画布编辑" title={undoDescription?`撤销：${undoDescription}`:'暂无可撤销操作'} disabled={!canUndo} onClick={onUndo}><Undo2 size={20} aria-hidden="true"/></button>
   <button type="button" aria-label="重做画布编辑" title={redoDescription?`重做：${redoDescription}`:'暂无可重做操作'} disabled={!canRedo} onClick={onRedo}><Redo2 size={20} aria-hidden="true"/></button>
   <span className="cv-tablet-dock-sep" aria-hidden="true"/>
   <button type="button" data-testid="tablet-canvas-fit-btn" aria-label="适应画面" title="适应画面：显示全部节点" disabled={fitDisabled} onClick={onFit}><Maximize2 size={20} aria-hidden="true"/></button>
   <span className="cv-tablet-dock-zoom" data-testid="tablet-canvas-zoom" aria-label={`画布缩放 ${percent}%`}>{percent}%</span>
   <button type="button" data-testid="tablet-canvas-dock-more" aria-label="更多画布工具" title="更多画布工具" aria-haspopup="menu" aria-expanded={!!menu} onClick={openMenu}><MoreHorizontal size={20} aria-hidden="true"/></button>
  </div>
  {menu&&<SidebarMenu label="更多画布工具" position={menu} onClose={()=>setMenu(null)} className="cv-tablet-dock-menu">
   {items.map(([id,label,Icon,action,disabled])=><button key={id} type="button" role="menuitem" data-menu-id={id} disabled={disabled} onClick={()=>run(action)}><Icon size={16} aria-hidden="true"/>{label}</button>)}
  </SidebarMenu>}
 </div>
}
