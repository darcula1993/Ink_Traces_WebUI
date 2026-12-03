// UI-W1-TASKS-20261203 (I-16): Ctrl/⌘+Z undo and Ctrl/⌘+Shift+Z (or Ctrl+Y) redo in the layer studio.
// Same scope rule as the canvas: never intercept while the user types in a field, while a modal
// dialog is open, or when another handler already consumed the key. Pure and Node-testable.

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false
  if (target.isContentEditable) return true
  const tag = String(target.tagName || '').toUpperCase()
  if (EDITABLE_TAGS.has(tag)) return true
  const role = typeof target.getAttribute === 'function' ? target.getAttribute('role') : null
  return role === 'textbox' || role === 'combobox' || role === 'spinbutton'
}

// Returns 'undo' | 'redo' | null.
export function layerHistoryShortcut(event, { modalOpen = false } = {}) {
  if (!event || event.defaultPrevented || event.isComposing || event.altKey) return null
  if (!(event.ctrlKey || event.metaKey)) return null
  if (modalOpen || isEditableTarget(event.target)) return null
  const key = String(event.key || '').toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (key === 'y' && !event.shiftKey && event.ctrlKey && !event.metaKey) return 'redo'
  return null
}
