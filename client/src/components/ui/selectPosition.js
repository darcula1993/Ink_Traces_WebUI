/**
 * Pure positioning helper for the portalled Select dropdown menu.
 * Clamps the horizontal coordinate inside [margin, viewportWidth - width - margin]
 * so right-aligned triggers never clip past the mobile viewport edge, and flips
 * vertically when space below is insufficient.
 */
export function computeSelectPosition({
  triggerRect,
  optionCount = 0,
  viewportWidth = 1440,
  viewportHeight = 900,
  menuWidth = 0,
  isMobile = false,
  margin = 8,
  gap = 4,
  maxHeight = 280,
  minMenuWidth = 160,
}) {
  if (!triggerRect) return null
  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1440
  const safeVh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 900
  const safeMargin = Math.max(0, Number(margin) || 0)
  const safeGap = Math.max(0, Number(gap) || 0)

  const maxWidth = Math.max(120, safeVw - safeMargin * 2)
  const triggerWidth = Math.max(0, Number(triggerRect.width) || 0)
  const width = Math.min(Math.max(triggerWidth, minMenuWidth), maxWidth)
  const measured = Number.isFinite(menuWidth) && menuWidth > 0 ? menuWidth : width
  const effectiveWidth = Math.min(Math.max(width, measured), maxWidth)

  const maxLeft = Math.max(safeMargin, safeVw - effectiveWidth - safeMargin)
  const rawLeft = Number.isFinite(triggerRect.left) ? triggerRect.left : safeMargin
  const left = Math.round(Math.max(safeMargin, Math.min(rawLeft, maxLeft)))

  const itemHeight = isMobile ? 42 : 34
  const estimatedHeight = Math.min(maxHeight, Math.max(1, optionCount) * itemHeight + 12)
  const below = safeVh - (Number(triggerRect.bottom) || 0) - safeMargin
  const above = (Number(triggerRect.top) || 0) - safeMargin
  const openUp = below < estimatedHeight && above > below
  const available = openUp ? above : below
  const maxH = Math.max(120, Math.min(maxHeight, Math.floor(available - safeGap)))

  return {
    left,
    width: Math.round(width),
    maxWidth: Math.round(maxWidth),
    top: openUp ? undefined : Math.round((Number(triggerRect.bottom) || 0) + safeGap),
    bottom: openUp ? Math.round(safeVh - (Number(triggerRect.top) || 0) + safeGap) : undefined,
    maxH,
    placement: openUp ? 'top' : 'bottom',
  }
}
