// MOB-M2-STREAM-20261203: while the prompt is being edited the compose page follows the visual
// viewport, so its parameter row sits right above the on-screen keyboard (iOS / Android).
import { useEffect } from 'react'
import { composeViewportBox } from './streamModel.js'

export default function useComposeViewport(ref, active) {
  useEffect(() => {
    const node = ref.current
    if (!active || !node) return undefined
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    document.body.classList.add('mobile-composing')
    const apply = () => {
      const box = composeViewportBox(vv, window.innerHeight)
      if (!box) return
      node.style.setProperty('--mts-vv-top', `${box.top}px`)
      node.style.setProperty('--mts-vv-height', `${box.height}px`)
      node.style.setProperty('--mts-kb', `${box.keyboard}px`)
      node.dataset.keyboard = box.keyboard > 80 ? 'open' : 'closed'
    }
    apply()
    vv?.addEventListener('resize', apply)
    vv?.addEventListener('scroll', apply)
    return () => {
      vv?.removeEventListener('resize', apply)
      vv?.removeEventListener('scroll', apply)
      document.body.classList.remove('mobile-composing')
      node.style.removeProperty('--mts-vv-top')
      node.style.removeProperty('--mts-vv-height')
      node.style.removeProperty('--mts-kb')
      delete node.dataset.keyboard
    }
  }, [ref, active])
}
