export const MOBILE_MAX_WIDTH = 767
export const TABLET_MAX_WIDTH = 1023
// UI-W1-MOBILE-20261203 (producer decision 12-03, audit Q1): touch devices (pointer: coarse) keep the
// tablet form up to 1024px wide so a 1024x768 landscape tablet no longer gets the dense desktop shell.
export const TOUCH_TABLET_MAX_WIDTH = 1024

export function classifyViewport(width, coarsePointer = false) {
  const safeWidth = Number.isFinite(width) && width > 0 ? Math.round(width) : 1440
  const coarse = Boolean(coarsePointer)
  const tabletMax = coarse ? TOUCH_TABLET_MAX_WIDTH : TABLET_MAX_WIDTH
  const isMobile = safeWidth <= MOBILE_MAX_WIDTH
  const isTablet = safeWidth > MOBILE_MAX_WIDTH && safeWidth <= tabletMax
  const isDesktop = safeWidth > tabletMax
  const mode = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop'
  return {
    mode,
    width: safeWidth,
    isMobile,
    isTablet,
    isDesktop,
    isCompact: isMobile || isTablet,
    isCoarsePointer: coarse,
  }
}
