// UI-W1-CANVAS-20261203 #1 (interaction I-01/I-02): canvas shortcuts (undo/redo, copy/paste, Delete, ?, Enter on the
// selected node) work whenever focus is not in a text control, not only while the canvas surface itself has focus —
// e.g. right after clicking a properties-panel or toolbar button. Menus, listboxes, players and any open modal keep
// their own keys. Inputs keep native text undo/copy/paste.
const EDITABLE_TAGS = ['INPUT', 'TEXTAREA', 'SELECT']
export function isEditableTarget(target) {
  if (!target) return false
  return EDITABLE_TAGS.includes(target.tagName) || !!target.isContentEditable || !!target.closest?.('select,[contenteditable=""],[contenteditable="true"]')
}
// `doc` is the document to look for open modals in (injectable for tests).
export function canvasShortcutScope(target, doc = globalThis.document) {
  if (!target || isEditableTarget(target)) return false
  if (target.closest?.('dialog,[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],video,audio,.cv-studio-overlay')) return false
  if (doc?.querySelector?.('[aria-modal="true"],dialog[open]')) return false
  return true
}
// Enter / Shift+Enter on a mouse-selected node: only when focus rests on the canvas surface or the page itself, so
// Enter keeps activating whichever button or link has focus.
export const passiveFocusTarget = (target, surface, doc = globalThis.document) => !!target && (target === surface || target === doc?.body || target === doc?.documentElement)
