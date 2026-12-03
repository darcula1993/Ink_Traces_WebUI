import React, { forwardRef } from 'react'
import { Eye, Film, Image, MoreHorizontal, Music, Plus, SlidersHorizontal, Sparkles } from 'lucide-react'
import CanvasVideoEstimate from './CanvasVideoEstimate'

const KIND_ICON = { image: Image, video: Film, audio: Music }
const GENERATE_LABEL = { image: '图片', video: '视频', audio: '音频' }

// MOB-M4-CANVAS-20261203 (scheme A §5): phone bottom edit card for one selected generation node — prompt, parameter
// chips (tap → 全部参数), cost estimate, the single 生成 button, 添加参考 and 全部参数. The card never runs anything on
// its own; generation stays an explicit tap on 生成. The prompt editor is passed in as children (shared @ mention
// editor from the studio).
const CanvasMobileEditCard = forwardRef(function CanvasMobileEditCard({
  node,
  statusText = '',
  referenceText = '',
  chips = [],
  estimate = null,
  disabledReason = '',
  taskBusy = false,
  hasMedia = false,
  onGenerate,
  onAddReference,
  onAllParams,
  onMore,
  onPreview,
  addReferenceDisabled = false,
  children,
}, ref) {
  if (!node) return null
  const Icon = KIND_ICON[node.type] || Image
  const kindLabel = GENERATE_LABEL[node.type] || ''
  const reasonId = `cv-mobile-generate-reason-${node.id}`
  return (
    <div
      ref={ref}
      className="cv-mobile-edit-card"
      data-testid="mobile-edit-card"
      data-node-id={node.id}
      role="region"
      aria-label={`编辑 ${node.title || '节点'}`}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="cv-mobile-edit-grab" aria-hidden="true" />
      <div className="cv-mobile-edit-head">
        <span className={`cv-mobile-edit-kind is-kind-${node.type}`} aria-hidden="true"><Icon size={16} /></span>
        <button type="button" className="cv-mobile-edit-title" onClick={onAllParams} aria-label={`${node.title || '节点'}：打开全部参数`}>
          <strong>{node.title || '节点'}</strong>
          <span>{[statusText, referenceText].filter(Boolean).join(' · ')}</span>
        </button>
        {hasMedia && onPreview && (
          <button type="button" className="cv-mobile-edit-icon" aria-label="预览结果" onClick={onPreview}><Eye size={18} aria-hidden="true" /></button>
        )}
      </div>
      <div className="cv-mobile-edit-prompt">{children}</div>
      <div className="cv-mobile-edit-row">
        <div className="cv-mobile-edit-chips" role="group" aria-label="参数摘要">
          {chips.map(chip => (
            <button key={chip.key} type="button" className="cv-mobile-edit-chip" data-testid={`mobile-edit-chip-${chip.key}`} aria-label={`${chip.title}：${chip.label}，打开全部参数`} onClick={onAllParams}>{chip.label}</button>
          ))}
        </div>
        {estimate && <span className="cv-mobile-edit-cost"><CanvasVideoEstimate estimate={estimate} /></span>}
        {disabledReason && <span id={reasonId} className="cv-sr-only" data-testid="mobile-edit-generate-reason">{disabledReason}</span>}
        <button
          type="button"
          className="btn btn-primary cv-mobile-edit-generate"
          data-testid="mobile-edit-generate"
          disabled={!!disabledReason}
          aria-label={taskBusy ? '生成中' : `生成${kindLabel}`}
          aria-describedby={disabledReason ? reasonId : undefined}
          title={disabledReason ? `无法生成：${disabledReason}` : `生成${kindLabel}`}
          onClick={onGenerate}
        >
          <Sparkles size={15} aria-hidden="true" />
          {taskBusy ? '生成中' : '生成'}
        </button>
      </div>
      <div className="cv-mobile-edit-actions">
        <button type="button" className="btn btn-ghost" data-testid="mobile-edit-add-ref" disabled={addReferenceDisabled} onClick={onAddReference}>
          <Plus size={16} aria-hidden="true" />添加参考
        </button>
        <button type="button" className="btn btn-ghost" data-testid="mobile-edit-all-params" onClick={onAllParams}>
          <SlidersHorizontal size={16} aria-hidden="true" />全部参数
        </button>
        <button type="button" className="btn btn-ghost cv-mobile-edit-more" aria-label="更多节点操作" onClick={onMore}>
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
})

export default CanvasMobileEditCard
