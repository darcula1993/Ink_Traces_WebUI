import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import useModalFocus, { isTopModal } from './useModalFocus'
import useKeyboardViewport from './useKeyboardViewport'
import './bottomSheet.css'

let activeSheetCount = 0
let previousOverflow = ''

const EXIT_DURATION_MS = 200
const DISMISS_DISTANCE_PX = 80
const FLICK_VELOCITY_PX_MS = 0.5
const FLICK_MIN_DISTANCE_PX = 32
const BASE_BACKDROP_ALPHA = 0.62

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
}

export default function BottomSheet({
  open = false,
  onClose,
  title = '',
  subtitle = '',
  headerExtra = null,
  footer = null,
  height = 'tall', // 'auto' | 'half' | 'tall' | 'full'
  className = '',
  bodyClassName = '',
  ariaLabel,
  testId,
  closeDisabled = false,
  swipeToClose = true,
  children,
}) {
  const sheetRef = useRef(null)
  const backdropRef = useRef(null)
  const bodyRef = useRef(null)
  const dragRef = useRef(null)
  const backdropDownRef = useRef(false)
  const closeTimerRef = useRef(null)
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)
  const [dragOffset, setDragOffset] = useState(0)

  useEffect(() => {
    window.clearTimeout(closeTimerRef.current)
    if (open) {
      setRendered(true)
      setClosing(false)
      setDragOffset(0)
      return undefined
    }
    if (!rendered) return undefined
    if (prefersReducedMotion()) {
      setClosing(false)
      setRendered(false)
      setDragOffset(0)
      return undefined
    }
    setClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false)
      setRendered(false)
      setDragOffset(0)
    }, EXIT_DURATION_MS)
    return () => window.clearTimeout(closeTimerRef.current)
  }, [open, rendered])

  useModalFocus(sheetRef, open)
  useKeyboardViewport(backdropRef, rendered)

  useEffect(() => {
    if (!open) return undefined
    if (activeSheetCount === 0) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    activeSheetCount += 1
    return () => {
      activeSheetCount = Math.max(0, activeSheetCount - 1)
      if (activeSheetCount === 0) {
        document.body.style.overflow = previousOverflow
      }
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = event => {
      if (event.key !== 'Escape' || closeDisabled || !isTopModal(sheetRef)) return
      event.preventDefault()
      event.stopPropagation()
      onClose?.()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, closeDisabled, onClose])

  const shouldDismiss = useCallback((dy, velocity) => {
    if (closeDisabled) return false
    return dy >= DISMISS_DISTANCE_PX || (velocity > FLICK_VELOCITY_PX_MS && dy >= FLICK_MIN_DISTANCE_PX)
  }, [closeDisabled])

  const recordSample = (state, clientY, timeStamp) => {
    const now = Number.isFinite(timeStamp) && timeStamp > 0 ? timeStamp : performance.now()
    state.samples.push({ y: clientY, t: now })
    // Keep a short sliding window (~110ms) for accurate flick velocity
    while (state.samples.length > 2 && now - state.samples[0].t > 110) {
      state.samples.shift()
    }
  }

  const computeVelocity = (state, clientY, timeStamp) => {
    const now = Number.isFinite(timeStamp) && timeStamp > 0 ? timeStamp : performance.now()
    const first = state.samples[0]
    if (!first) return 0
    const dt = Math.max(1, now - first.t)
    return (clientY - first.y) / dt
  }

  // Body scroll-top handoff: when .ink-sheet-body is at scrollTop <= 0 and user pulls down,
  // seamlessly hand off the touch gesture to sheet dismissal without breaking inner scrolling.
  useEffect(() => {
    const body = bodyRef.current
    if (!rendered || !open || !swipeToClose || closeDisabled || !body) return undefined

    let touchState = null

    const onTouchStart = event => {
      if (event.touches.length !== 1) return
      if (body.scrollTop > 0) return
      if (event.target?.closest?.('input[type="range"], textarea, [data-no-sheet-drag]')) return
      const touch = event.touches[0]
      touchState = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        originY: touch.clientY,
        active: false,
        cancelled: false,
        samples: [{ y: touch.clientY, t: event.timeStamp || performance.now() }],
      }
    }

    const onTouchMove = event => {
      if (!touchState || touchState.cancelled) return
      const touch = Array.from(event.touches).find(item => item.identifier === touchState.id)
      if (!touch) return
      const dx = touch.clientX - touchState.startX
      const dy = touch.clientY - touchState.startY

      if (!touchState.active) {
        if (body.scrollTop > 0 || dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          touchState.cancelled = true
          return
        }
        if (dy < 8) return
        touchState.active = true
        touchState.originY = touch.clientY
        touchState.samples = [{ y: touch.clientY, t: event.timeStamp || performance.now() }]
      }

      if (event.cancelable) event.preventDefault()
      const offset = Math.max(0, touch.clientY - touchState.originY)
      recordSample(touchState, touch.clientY, event.timeStamp)
      setDragOffset(offset)
    }

    const finishTouch = (event, cancelled) => {
      if (!touchState) return
      const state = touchState
      touchState = null
      if (!state.active) return
      if (cancelled) {
        setDragOffset(0)
        return
      }
      const touch = Array.from(event.changedTouches || []).find(item => item.identifier === state.id)
      const endY = touch ? touch.clientY : state.samples[state.samples.length - 1]?.y ?? state.originY
      const dy = Math.max(0, endY - state.originY)
      const velocity = computeVelocity(state, endY, event.timeStamp)
      if (shouldDismiss(dy, velocity)) {
        onClose?.()
      } else {
        setDragOffset(0)
      }
    }

    const onTouchEnd = event => finishTouch(event, false)
    const onTouchCancel = event => finishTouch(event, true)

    body.addEventListener('touchstart', onTouchStart, { passive: true })
    body.addEventListener('touchmove', onTouchMove, { passive: false })
    body.addEventListener('touchend', onTouchEnd, { passive: true })
    body.addEventListener('touchcancel', onTouchCancel, { passive: true })
    return () => {
      body.removeEventListener('touchstart', onTouchStart)
      body.removeEventListener('touchmove', onTouchMove)
      body.removeEventListener('touchend', onTouchEnd)
      body.removeEventListener('touchcancel', onTouchCancel)
    }
  }, [rendered, open, swipeToClose, closeDisabled, shouldDismiss, onClose])

  if (!rendered) return null

  const handleDragStart = event => {
    if (!swipeToClose || closeDisabled || closing) return
    // UI-W1-MOBILE-20261203: the header is a drag zone too, but its buttons/inputs keep their own gestures.
    if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return
    if (event.button != null && event.button !== 0 && event.pointerType === 'mouse') return
    const now = event.timeStamp || performance.now()
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      samples: [{ y: event.clientY, t: now }],
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const handleDragMove = event => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    const dy = Math.max(0, event.clientY - state.startY)
    recordSample(state, event.clientY, event.timeStamp)
    setDragOffset(dy)
  }

  const handleDragEnd = event => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    dragRef.current = null
    const dy = Math.max(0, event.clientY - state.startY)
    const velocity = computeVelocity(state, event.clientY, event.timeStamp)
    if (shouldDismiss(dy, velocity)) {
      onClose?.()
    } else {
      setDragOffset(0)
    }
  }

  const handleDragCancel = () => {
    dragRef.current = null
    setDragOffset(0)
  }

  const heightClass = ['auto', 'half', 'tall', 'full'].includes(height) ? `is-${height}` : 'is-tall'
  const label = ariaLabel || title || '抽屉面板'
  const sheetHeight = sheetRef.current?.offsetHeight || 360
  const backdropStyle = dragOffset > 0 && !closing
    ? {
        backgroundColor: `rgba(2, 2, 4, ${(BASE_BACKDROP_ALPHA * Math.max(0.14, 1 - dragOffset / Math.max(240, sheetHeight * 0.78))).toFixed(3)})`,
      }
    : undefined

  return createPortal(
    <div
      ref={backdropRef}
      className={`ink-sheet-backdrop ${closing ? 'is-closing' : ''}`.trim()}
      style={backdropStyle}
      data-testid={testId ? `${testId}-backdrop` : undefined}
      onPointerDown={event => {
        event.stopPropagation()
        backdropDownRef.current = event.target === event.currentTarget
      }}
      onClick={event => {
        // UI-W1-MOBILE-20261203: close on the completed tap (down + up on the backdrop), not on
        // pointerdown, so the tap's click never falls through to the content under the sheet.
        const startedOnBackdrop = backdropDownRef.current
        backdropDownRef.current = false
        if (startedOnBackdrop && event.target === event.currentTarget && !closeDisabled && !closing) {
          onClose?.()
        }
      }}
    >
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-testid={testId}
        className={`ink-sheet ${heightClass} ${dragOffset > 0 ? 'is-dragging' : ''} ${closing ? 'is-closing' : ''} ${className}`.trim()}
        style={
          closing
            ? { '--sheet-exit-from': `${Math.round(dragOffset)}px` }
            : dragOffset > 0
              ? { transform: `translate3d(0, ${Math.round(dragOffset)}px, 0)` }
              : undefined
        }
        onPointerDown={event => event.stopPropagation()}
      >
        {swipeToClose && (
          <div
            className="ink-sheet-grab"
            aria-hidden="true"
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragCancel}
          >
            <span className="ink-sheet-pill" />
          </div>
        )}
        {(title || headerExtra || onClose) && (
          <header
            className="ink-sheet-head"
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragCancel}
          >
            <div className="ink-sheet-heading">
              {title && <h2 className="ink-sheet-title">{title}</h2>}
              {subtitle && <p className="ink-sheet-subtitle">{subtitle}</p>}
            </div>
            <div className="ink-sheet-head-actions">
              {headerExtra}
              {onClose && (
                <button
                  type="button"
                  className="btn btn-icon ink-sheet-close"
                  aria-label={`关闭${title || '面板'}`}
                  disabled={closeDisabled}
                  onClick={onClose}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          </header>
        )}
        <div ref={bodyRef} className={`ink-sheet-body ${bodyClassName}`.trim()}>
          {children}
        </div>
        {footer && (
          <footer className="ink-sheet-footer">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body
  )
}
