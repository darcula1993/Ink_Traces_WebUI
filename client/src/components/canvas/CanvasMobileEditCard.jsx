import React, { forwardRef, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Eye,
  Film,
  Image,
  MoreHorizontal,
  Music,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import CanvasVideoEstimate from './CanvasVideoEstimate'

const KIND_ICON = { image: Image, video: Film, audio: Music }
const GENERATE_LABEL = { image: '图片', video: '视频', audio: '音频' }
const DISMISS_DRAG_PX = 56

// MOB-M4-CANVAS-20261203 + Mobile App V3: phone bottom edit card for one selected generation node — real pull-down
// handle to dismiss (>=56px), explicit 44px close button, visible disabled-reason hint above the single 生成 button,
// parameter chips that deep-link into the matching section of the zero-<select> parameter sheet, and the shared @
// mention prompt editor passed in as children. Never auto-runs; generation stays an explicit tap on 生成.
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
  onClose,
  addReferenceDisabled = false,
  children,
}, ref) {
  const dragRef = useRef(null)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    dragRef.current = null
    setDragY(0)
    setDragging(false)
  }, [node?.id])

  if (!node) return null
  const Icon = KIND_ICON[node.type] || Image
  const kindLabel = GENERATE_LABEL[node.type] || ''
  const reasonId = `cv-mobile-generate-reason-${node.id}`

  const handleGrabDown = event => {
    event.stopPropagation()
    if (event.button != null && event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startTime: Date.now() }
    setDragging(true)
    setDragY(0)
  }

  const handleGrabMove = event => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    event.stopPropagation()
    const dy = event.clientY - state.startY
    if (dy >= 0) setDragY(Math.min(220, dy))
    else setDragY(Math.max(-10, dy * 0.14))
  }

  const finishGrab = (event, cancelled = false) => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    event.stopPropagation()
    dragRef.current = null
    setDragging(false)
    if (cancelled) {
      setDragY(0)
      return
    }
    const dy = event.clientY - state.startY
    const elapsed = Math.max(1, Date.now() - state.startTime)
    const velocity = dy / elapsed
    if (dy >= DISMISS_DRAG_PX || (dy >= 32 && velocity > 0.45)) {
      setDragY(0)
      onClose?.()
      return
    }
    setDragY(0)
  }

  const chipSectionFor = chipKey => {
    if (chipKey === 'model' && node.type === 'image') return 'provider'
    return chipKey || ''
  }

  const cardStyle = dragY !== 0
    ? {
        transform: `translate3d(0, ${Math.round(dragY)}px, 0)`,
        opacity: dragY > 0 ? Math.max(0.55, 1 - dragY / 260) : 1,
      }
    : undefined

  return (
    <div
      ref={ref}
      className={`cv-mobile-edit-card ${dragging ? 'is-dragging' : ''}`}
      style={cardStyle}
      data-testid="mobile-edit-card"
      data-node-id={node.id}
      role="region"
      aria-label={`编辑 ${node.title || '节点'}`}
      onPointerDown={event => event.stopPropagation()}
    >
      <div
        className="cv-mobile-edit-grab-zone"
        data-testid="mobile-edit-grab"
        aria-hidden="true"
        onPointerDown={handleGrabDown}
        onPointerMove={handleGrabMove}
        onPointerUp={event => finishGrab(event, false)}
        onPointerCancel={event => finishGrab(event, true)}
      >
        <div className="cv-mobile-edit-grab" />
      </div>
      <div className="cv-mobile-edit-head">
        <span className={`cv-mobile-edit-kind is-kind-${node.type}`} aria-hidden="true"><Icon size={16} /></span>
        <button type="button" className="cv-mobile-edit-title" onClick={() => onAllParams?.('')} aria-label={`${node.title || '节点'}：打开全部参数`}>
          <strong>{node.title || '节点'}</strong>
          <span>{[statusText, referenceText].filter(Boolean).join(' · ')}</span>
        </button>
        {hasMedia && onPreview && (
          <button type="button" className="cv-mobile-edit-icon" aria-label="预览结果" onClick={onPreview}><Eye size={18} aria-hidden="true" /></button>
        )}
        {onClose && (
          <button
            type="button"
            className="cv-mobile-edit-icon cv-mobile-edit-close"
            data-testid="mobile-edit-close"
            aria-label="收起编辑卡"
            title="收起编辑卡"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="cv-mobile-edit-prompt">{children}</div>
      {disabledReason && (
        <div
          id={reasonId}
          className="cv-mobile-edit-reason"
          role="status"
          data-testid="mobile-edit-generate-reason"
        >
          <AlertCircle size={13} aria-hidden="true" />
          <span>{disabledReason}</span>
        </div>
      )}
      <div className="cv-mobile-edit-row">
        <div className="cv-mobile-edit-chips" role="group" aria-label="参数摘要">
          {chips.map(chip => (
            <button
              key={chip.key}
              type="button"
              className="cv-mobile-edit-chip"
              data-testid={`mobile-edit-chip-${chip.key}`}
              aria-label={`${chip.title}：${chip.label}，打开全部参数`}
              onClick={() => onAllParams?.(chipSectionFor(chip.key))}
            >
              {chip.label}
            </button>
          ))}
        </div>
        {estimate && <span className="cv-mobile-edit-cost"><CanvasVideoEstimate estimate={estimate} /></span>}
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
        <button type="button" className="btn btn-ghost" data-testid="mobile-edit-all-params" onClick={() => onAllParams?.('')}>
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
