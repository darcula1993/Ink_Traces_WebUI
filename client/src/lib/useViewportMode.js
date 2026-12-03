import { useEffect, useState } from 'react'
import { classifyViewport, MOBILE_MAX_WIDTH, TABLET_MAX_WIDTH, TOUCH_TABLET_MAX_WIDTH } from './viewportMode.js'

export { classifyViewport, MOBILE_MAX_WIDTH, TABLET_MAX_WIDTH, TOUCH_TABLET_MAX_WIDTH }

function readCurrentViewport() {
  if (typeof window === 'undefined') return classifyViewport(1440, false)
  const width = window.innerWidth || document.documentElement?.clientWidth || 1440
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches)
  return classifyViewport(width, coarse)
}

function sameViewportState(a, b) {
  return (
    a.mode === b.mode &&
    a.isCoarsePointer === b.isCoarsePointer &&
    a.isMobile === b.isMobile &&
    a.isTablet === b.isTablet
  )
}

export default function useViewportMode() {
  const [state, setState] = useState(readCurrentViewport)

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    let frame = 0
    const sync = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = readCurrentViewport()
        setState(prev => (sameViewportState(prev, next) ? prev : next))
      })
    }

    const mobileMq = window.matchMedia?.(`(max-width: ${MOBILE_MAX_WIDTH}px)`)
    const tabletMq = window.matchMedia?.(`(max-width: ${TABLET_MAX_WIDTH}px)`)
    const touchTabletMq = window.matchMedia?.(`(max-width: ${TOUCH_TABLET_MAX_WIDTH}px)`)
    const pointerMq = window.matchMedia?.('(pointer: coarse)')

    mobileMq?.addEventListener?.('change', sync)
    tabletMq?.addEventListener?.('change', sync)
    touchTabletMq?.addEventListener?.('change', sync)
    pointerMq?.addEventListener?.('change', sync)
    window.addEventListener('resize', sync, { passive: true })
    window.addEventListener('orientationchange', sync, { passive: true })
    sync()

    return () => {
      if (frame) cancelAnimationFrame(frame)
      mobileMq?.removeEventListener?.('change', sync)
      tabletMq?.removeEventListener?.('change', sync)
      touchTabletMq?.removeEventListener?.('change', sync)
      pointerMq?.removeEventListener?.('change', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
    }
  }, [])

  return state
}
