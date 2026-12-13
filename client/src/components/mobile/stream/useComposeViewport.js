import { useEffect } from 'react'
import useKeyboardViewport from '../../ui/useKeyboardViewport.js'

export default function useComposeViewport(ref, active) {
  useKeyboardViewport(ref, active)
  useEffect(() => {
    if (!active) return undefined
    document.body.classList.add('mobile-composing')
    return () => document.body.classList.remove('mobile-composing')
  }, [active])
}
