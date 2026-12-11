import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

export const MOBILE_HEADER_SLOT_ID = 'mobile-header-actions-slot'
export const MOBILE_HEADER_SLOT_EVENT = 'nb:mobile-header-slot-ready'

/**
 * Portal page-owned compact actions into the single mobile `.app-header` bar,
 * eliminating redundant double headers across Canvas, Library, Tasks, and Layer Studio
 * while keeping `.app-header` and `.shell-header-title` intact for navigation semantics.
 */
export default function MobileHeaderSlot({ children, active = true }) {
  const [target, setTarget] = useState(() =>
    active && typeof document !== 'undefined' ? document.getElementById(MOBILE_HEADER_SLOT_ID) : null
  )

  useEffect(() => {
    if (!active || typeof document === 'undefined') {
      setTarget(null)
      return undefined
    }
    const sync = () => setTarget(document.getElementById(MOBILE_HEADER_SLOT_ID))
    sync()
    window.addEventListener(MOBILE_HEADER_SLOT_EVENT, sync)
    return () => window.removeEventListener(MOBILE_HEADER_SLOT_EVENT, sync)
  }, [active])

  if (!active || !target) return null
  return createPortal(children, target)
}
