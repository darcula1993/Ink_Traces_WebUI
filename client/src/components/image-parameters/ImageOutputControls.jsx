import React,{useState} from 'react'
import {isSeedream55,imageCapabilities,imageResolutionOptions,imageEffectiveParams,imageDefaults,imageSizePatch} from '../../lib/imageGenerationRules'
import {alignSeedreamDimension,fitSeedreamSizeToReference,formatDimensionRatio} from '../../lib/generationSettings'
import './image-parameters.css'
// PROPS-PANEL-REDESIGN-20261118 + UNIFY-PROPS-PANEL-20261122: variant="panel" (canvas right properties panel
// and standalone image tool) reorders the same fields into one column and moves 自定义尺寸 / 图片背景 / 添加水印
// into the panel's collapsible 高级 group (Advanced, supplied by the panel). Fields, labels, validation and patches are shared.
export default function ImageOutputControls({provider,params,onChange,model,hideModel=false,references=[],dimensions,issues=[],metadataError='',children,variant,fieldPrefix,Advanced,advancedAutoOpenSignal=0}){
 const [referenceId,setReferenceId]=useState(''),[notice,setNotice]=useState(''),p=imageEffectiveParams(provider,params),spec=imageCapabilities(provider,model),eligible=provider==='ark'&&(isSeedream55(model)||(references.length===1&&references[0].has_alpha===true))
 const change=patch=>{setNotice('');const next=imageSizePatch(provider,params,patch,model);dimensions.sync(next);onChange(next)},refs=references.filter(a=>a.width>0&&a.height>0),selected=refs.find(a=>String(a.id)===referenceId)
 function fit(asset){const size=fitSeedreamSizeToReference(asset.width,asset.height,spec.maxPixels);if(size.error){setNotice(size.error);return}change({ratio:'custom',custom_width:size.width,custom_height:size.height});setNotice(size.adjusted?`参考素材 ${asset.width}×${asset.height} 已适配为 ${size.width}×${size.height}`:'已使用参考素材尺寸')}
 const field=(name,label,values)=> <label className="ip-field">{label}<select aria-label={label} disabled={name==='output_format'&&p.background==='transparent'} value={p[name]} onChange={e=>change({[name]:e.target.value})}>{!values.includes(p[name])&&<option value={p[name]}>原值 {p[name]} 不适用</option>}{values.map(value=><option key={value} value={value}>{value==='auto'?'Auto':value==='custom'?'自定义尺寸':value}</option>)}</select></label>
 const modelEl=<div className="ip-model" aria-label="有效图片模型">模型：<strong title={model}>{model}</strong><small>由当前接口配置决定</small></div>
 const sizeEl=<fieldset className="ip-size"><legend>自定义尺寸</legend><div className="ip-size-tools"><button type="button" aria-label="交换宽高" onClick={()=>change({ratio:'custom',custom_width:p.custom_height,custom_height:p.custom_width})}>交换宽高</button><button type="button" aria-label={p.lock_aspect_ratio?'解除宽高比锁定':'锁定宽高比'} aria-pressed={p.lock_aspect_ratio} onClick={()=>change({lock_aspect_ratio:!p.lock_aspect_ratio})}>{p.lock_aspect_ratio?'已锁定':'锁定比例'}</button><button type="button" aria-label="对齐到 16 px" onClick={()=>change({ratio:'custom',custom_width:alignSeedreamDimension(p.custom_width),custom_height:alignSeedreamDimension(p.custom_height)})}>16px对齐</button></div><div className="ip-grid">{['custom_width','custom_height'].map((field,index)=><label className="ip-field" key={field}>{index?'高度':'宽度'}<input type="number" min="16" step="16" aria-label={index?'自定义图片高度':'自定义图片宽度'} value={dimensions.draft[field]} onChange={e=>dimensions.change(field,e.target.value)} onBlur={()=>dimensions.commit(field)}/></label>)}</div><small>{formatDimensionRatio(p.custom_width,p.custom_height)} · 16px倍数 · 921600–{spec.maxPixels}像素</small><div className="ip-reference-size"><select aria-label="参考素材尺寸" value={selected?referenceId:''} disabled={!refs.length} onChange={e=>{setReferenceId(e.target.value);const asset=refs.find(a=>String(a.id)===e.target.value);if(asset)fit(asset)}}><option value="">{references.length?'选择参考图片尺寸':'暂无参考素材'}</option>{refs.map((asset,index)=><option key={asset.id} value={asset.id}>{index+1}. {asset.name} · {asset.width}×{asset.height}</option>)}</select><button type="button" aria-label="使用参考素材尺寸" disabled={!selected} onClick={()=>fit(selected)}>使用尺寸</button></div></fieldset>
 const backgroundEl=<label className="ip-field" title={eligible?'':'需要一张带 Alpha 通道的参考图'}>图片背景<select aria-label="图片背景" value={isSeedream55(model)&&p.background==='default'?'auto':p.background} disabled={!eligible&&p.background==='default'} onChange={e=>change({background:e.target.value,...(e.target.value==='transparent'?{output_format:'png'}:{})})}>{(isSeedream55(model)?['auto','transparent','opaque']:['default','transparent','opaque']).map((value,index)=><option key={value} value={value} disabled={value!=='default'&&!eligible}>{[isSeedream55(model)?'自动':'默认','透明','不透明'][index]}</option>)}</select><small>{eligible?'透明背景需 PNG':'需要一张带 Alpha 通道的参考图'}</small></label>
 const watermarkEl=<label className="ip-toggle"><input role="switch" aria-label="添加水印" type="checkbox" aria-checked={p.watermark===true} checked={p.watermark===true} onChange={e=>change({watermark:e.target.checked})}/>添加水印</label>
 const messages=<>{metadataError&&<small role="status">{metadataError}</small>}{notice&&<small role="status">{notice}</small>}{dimensions.error&&spec.custom&&<p role="alert">{dimensions.error}</p>}{issues.length>0&&<div className="ip-errors" role="alert">{issues.map(issue=><p key={issue}>{issue}</p>)}<button type="button" onClick={()=>{const next=imageDefaults(provider);dimensions.sync(next);onChange(next)}}>重设为当前接口默认参数</button></div>}</>
 if(variant==='panel'){
  const prefixed=(name,label,values)=>{const prefix=fieldPrefix?.(name,p[name]);const el=field(name,label,values);return prefix?<div className="ip-prefixed" key={name} data-field={name}>{prefix}{el}</div>:el}
  const modelPrefix=fieldPrefix?.('model',model)
  const summary=[spec.custom&&p.ratio==='custom'?`${p.custom_width}×${p.custom_height}`:'',provider==='ark'&&!['default','auto'].includes(p.background)?({transparent:'透明背景',opaque:'不透明背景'}[p.background]||p.background):'',p.watermark===true?'水印':'无水印'].filter(Boolean).join(' · ')
  const advanced=<>{spec.custom&&sizeEl}{provider==='ark'&&backgroundEl}{watermarkEl}</>
  const autoOpen=p.ratio==='custom'||issues.length>0||(provider==='ark'&&!['default','auto'].includes(p.background))||p.watermark===true
  return <div className="ip-controls is-panel">
  {model&&!hideModel&&<div className={`ip-model ${modelPrefix?'has-prefix':''}`} aria-label="有效图片模型"><span className="ip-model-label">模型<small>由当前接口配置决定</small></span><strong title={model}>{model}</strong>{modelPrefix}</div>}
  {prefixed('ratio','画幅',spec.ratios)}{p.ratio!=='custom'&&field('resolution','图片分辨率',imageResolutionOptions(spec,p.ratio))}{field('output_format','图片输出格式',spec.formats)}
  {Advanced?<Advanced summary={summary} autoOpen={autoOpen} autoOpenSignal={advancedAutoOpenSignal}>{advanced}</Advanced>:advanced}
  {messages}
  </div>
 }
 return <div className="ip-controls">
 {model&&!hideModel&&modelEl}
 <div className="ip-grid">{field('ratio','画幅',spec.ratios)}{p.ratio!=='custom'&&field('resolution','图片分辨率',imageResolutionOptions(spec,p.ratio))}{field('output_format','图片输出格式',spec.formats)}</div>
 {spec.custom&&sizeEl}
 {provider==='ark'&&backgroundEl}
 {watermarkEl}
 {messages}
 </div>
}
