import { useEffect } from 'react'

// The keyboard can both shrink and pan the visible area on touch devices.
// Keep browser zoom independent of the app's keyboard layout.
export function keyboardViewportBox(vv, innerHeight) {
  if (!vv || !Number.isFinite(vv.height) || vv.height <= 0 || vv.scale > 1.01) return null
  const top = Math.max(0, Math.round(vv.offsetTop || 0))
  const height = Math.round(vv.height)
  const keyboard = Number.isFinite(innerHeight) ? Math.max(0, Math.round(innerHeight - height - top)) : 0
  return { top, height, keyboard }
}

export default function useKeyboardViewport(ref, active) {
  useEffect(() => {
    const node = ref.current
    const vv = window.visualViewport
    if (!active || !node || !vv) return undefined
    const reset = () => {
      node.style.removeProperty('--vv-top')
      node.style.removeProperty('--vv-height')
      delete node.dataset.keyboard
    }
    const apply = () => {
      const box = keyboardViewportBox(vv, window.innerHeight)
      if (!box) return reset()
      node.style.setProperty('--vv-top', `${box.top}px`)
      node.style.setProperty('--vv-height', `${box.height}px`)
      node.dataset.keyboard = box.keyboard > 80 ? 'open' : 'closed'
    }
    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    return () => {
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      reset()
    }
  }, [ref, active])
}
