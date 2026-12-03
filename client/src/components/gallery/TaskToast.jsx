import React, { useEffect } from 'react'
import ReactDOM from 'react-dom'
import { Check, X } from 'lucide-react'

// UI-W1-TASKS-20261203 (I-14): short feedback after restoring / deleting tasks, optionally with one
// follow-up action ("查看" / "撤销"). Polite live region, auto-dismisses, never steals focus.
export const TASK_TOAST_MS = 6000

export default function TaskToast({ toast, onDismiss }) {
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(onDismiss, toast.duration || TASK_TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [toast, onDismiss])
  if (!toast || typeof document === 'undefined') return null
  return ReactDOM.createPortal(
    <div className="task-toast" role="status" aria-live="polite" data-testid="task-toast" data-tone={toast.tone || 'info'}>
      <Check size={14} className="task-toast-icon" aria-hidden="true" />
      <span className="task-toast-text">{toast.text}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          className="task-toast-action"
          data-testid="task-toast-action"
          onClick={() => { const action = toast.onAction; onDismiss(); action() }}
        >
          {toast.actionLabel}
        </button>
      )}
      <button type="button" className="task-toast-close" aria-label="关闭提示" onClick={onDismiss}><X size={13} /></button>
    </div>,
    document.body,
  )
}
