export const MOBILE_MAX_WIDTH = 767
export const TABLET_MAX_WIDTH = 1023

export function classifyViewport(width, coarsePointer = false) {
  const safeWidth = Number.isFinite(width) && width > 0 ? Math.round(width) : 1440
  const isMobile = safeWidth <= MOBILE_MAX_WIDTH
  const isTablet = safeWidth > MOBILE_MAX_WIDTH && safeWidth <= TABLET_MAX_WIDTH
  const isDesktop = safeWidth > TABLET_MAX_WIDTH
  const mode = isMobile ? 'mobile' : isTablet ? 'tablet' : 'desktop'
  return {
    mode,
    width: safeWidth,
    isMobile,
    isTablet,
    isDesktop,
    isCompact: isMobile || isTablet,
    isCoarsePointer: Boolean(coarsePointer),
  }
}
