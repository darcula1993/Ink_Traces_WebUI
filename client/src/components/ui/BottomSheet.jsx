import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import useModalFocus, { isTopModal } from './useModalFocus'
import './bottomSheet.css'

let activeSheetCount = 0
let previousOverflow = ''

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
  const dragRef = useRef(null)
  const backdropDownRef = useRef(false)
  const [dragOffset, setDragOffset] = useState(0)

  useModalFocus(sheetRef, open)

  useEffect(() => {
    if (!open) {
      setDragOffset(0)
      return undefined
    }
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

  if (!open) return null

  const handleDragStart = event => {
    if (!swipeToClose || closeDisabled) return
    // UI-W1-MOBILE-20261203: the header is a drag zone too, but its buttons/inputs keep their own gestures.
    if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return
    if (event.button != null && event.button !== 0 && event.pointerType === 'mouse') return
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const handleDragMove = event => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    const dy = Math.max(0, event.clientY - state.startY)
    setDragOffset(dy)
  }

  const handleDragEnd = event => {
    const state = dragRef.current
    if (!state || state.pointerId !== event.pointerId) return
    dragRef.current = null
    const dy = Math.max(0, event.clientY - state.startY)
    setDragOffset(0)
    if (dy >= 72 && !closeDisabled) {
      onClose?.()
    }
  }

  const handleDragCancel = () => {
    dragRef.current = null
    setDragOffset(0)
  }

  const heightClass = ['auto', 'half', 'tall', 'full'].includes(height) ? `is-${height}` : 'is-tall'
  const label = ariaLabel || title || '抽屉面板'

  return createPortal(
    <div
      className="ink-sheet-backdrop"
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
        if (startedOnBackdrop && event.target === event.currentTarget && !closeDisabled) {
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
        className={`ink-sheet ${heightClass} ${dragOffset > 0 ? 'is-dragging' : ''} ${className}`.trim()}
        style={dragOffset > 0 ? { transform: `translate3d(0, ${Math.round(dragOffset)}px, 0)` } : undefined}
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
        <div className={`ink-sheet-body ${bodyClassName}`.trim()}>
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
