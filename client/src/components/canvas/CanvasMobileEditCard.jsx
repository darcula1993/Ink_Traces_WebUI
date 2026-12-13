import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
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
import MobileCostButton from '../mobile/MobileCostButton.jsx'
import useKeyboardViewport from '../ui/useKeyboardViewport.js'

const KIND_ICON = { image: Image, video: Film, audio: Music }
const GENERATE_LABEL = { image: '图片', video: '视频', audio: '音频' }
const DISMISS_DRAG_PX = 56

// MOB-M4-CANVAS-20261203 + Mobile App V3: phone bottom edit card for one selected generation node — real pull-down
// handle to dismiss (>=56px), explicit 44px close button, visible disabled-reason hint above the single 生成 button,
// one settings entry with the current choices in its accessible description, and the shared @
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
  const cardRef = useRef(null)
  const pressedButton = useRef(null)
  useImperativeHandle(ref, () => cardRef.current, [])
  const [editingPrompt, setEditingPrompt] = useState(false)
  useKeyboardViewport(cardRef, editingPrompt)
  const dragRef = useRef(null)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    pressedButton.current = null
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

  const settingsSummary = chips.map(chip => `${chip.title} ${chip.label}`).join('，')
  const cardStyle = dragY !== 0
    ? {
        transform: `translate3d(0, ${Math.round(dragY)}px, 0)`,
        opacity: dragY > 0 ? Math.max(0.55, 1 - dragY / 260) : 1,
      }
    : undefined

  return (
    <div
      ref={cardRef}
      className={`cv-mobile-edit-card ${dragging ? 'is-dragging' : ''}`}
      style={cardStyle}
      data-testid="mobile-edit-card"
      data-node-id={node.id}
      role="region"
      aria-label={`编辑 ${node.title || '节点'}`}
      onPointerDownCapture={event => { pressedButton.current = event.target.closest('button') }}
      onPointerCancelCapture={() => { pressedButton.current = null }}
      onClickCapture={event => {
        // Selecting a node mounts this card during pointerdown. On touch screens
        // the resulting click can land on a new button under the original finger.
        const pressed = pressedButton.current
        pressedButton.current = null
        if (event.detail > 0 && pressed !== event.target.closest('button')) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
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
        <button type="button" className="cv-mobile-edit-done" onClick={() => cardRef.current?.querySelector('textarea')?.blur()}>
          完成
        </button>
        {hasMedia && onPreview && (
          <button type="button" className="cv-mobile-edit-icon" aria-label="预览结果" onClick={onPreview}><Eye size={18} aria-hidden="true" /></button>
        )}
        <button type="button" className="cv-mobile-edit-icon" aria-label="更多节点操作" onClick={onMore}>
          <MoreHorizontal size={20} aria-hidden="true" />
        </button>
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
      <div className="cv-mobile-edit-form">
        <div
          className="cv-mobile-edit-prompt"
          onFocusCapture={() => setEditingPrompt(true)}
          onBlurCapture={() => setEditingPrompt(false)}
        >
          {children}
        </div>
      </div>
      {disabledReason && (
        <div
          id={reasonId}
          className={`cv-mobile-edit-reason${disabledReason === '请先输入提示词' ? ' is-hint' : ''}`}
          role="status"
          data-testid="mobile-edit-generate-reason"
        >
          <AlertCircle size={13} aria-hidden="true" />
          <span>{disabledReason}</span>
        </div>
      )}
      <div className="cv-mobile-edit-row">
        <div className="cv-mobile-edit-actions">
          <button type="button" className="btn btn-ghost" data-testid="mobile-edit-add-ref" aria-label="添加参考" disabled={addReferenceDisabled} onClick={onAddReference}>
            <Plus size={20} aria-hidden="true" /><span>参考</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            data-testid="mobile-edit-all-params"
            aria-label="参数设置"
            aria-description={settingsSummary}
            aria-haspopup="dialog"
            title={settingsSummary}
            onClick={() => onAllParams?.('')}
          >
            <SlidersHorizontal size={19} aria-hidden="true" /><span>设置</span>
          </button>
        </div>
        {estimate && (
          <MobileCostButton
            amount={estimate.amount ?? estimate.text}
            tone={estimate.known ? 'default' : 'muted'}
            testId={estimate.testId}
            title={estimate.title}
            label={`${estimate.label || estimate.text}，打开参数设置`}
            onClick={() => onAllParams?.('')}
          />
        )}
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
          {taskBusy ? '生成中' : `生成${kindLabel}`}
        </button>
      </div>
    </div>
  )
})

export default CanvasMobileEditCard
