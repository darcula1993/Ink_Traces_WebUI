import { useCallback, useRef } from 'react'

// UI-MOTION-20261223: one selected plate that slides between the items of a segmented control, instead of each item
// switching its own background. The plate is `[data-slide]::before` (styles/motion.css); this only measures.
// Selection stays on the items (aria-pressed / aria-selected / class), and without this script they show it themselves.
const SELECTED = '[aria-pressed="true"], [aria-selected="true"], [aria-expanded="true"], [aria-current="page"]'

export function attachSlidingIndicator(box, selector = SELECTED) {
  let frame = 0
  const place = () => {
    const item = box.querySelector(selector)
    if (!item?.offsetWidth) { box.removeAttribute('data-slide'); return }
    // Positioning comes first: offsetLeft/Top are relative to the box only once it is positioned.
    const arriving = !box.dataset.slide
    if (arriving) box.dataset.slide = 'placed'
    box.style.setProperty('--slide-x', `${item.offsetLeft}px`)
    box.style.setProperty('--slide-y', `${item.offsetTop}px`)
    box.style.setProperty('--slide-w', `${item.offsetWidth}px`)
    box.style.setProperty('--slide-h', `${item.offsetHeight}px`)
    // The first placement is not a move; later ones are.
    if (arriving) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { if (box.dataset.slide) box.dataset.slide = 'ready' }) }
  }
  place()
  const changes = new MutationObserver(place)
  changes.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'aria-expanded', 'aria-current'] })
  const sizes = new ResizeObserver(place)
  sizes.observe(box)
  return () => { cancelAnimationFrame(frame); changes.disconnect(); sizes.disconnect() }
}

export default function useSlidingIndicator(selector) {
  const detach = useRef(null)
  return useCallback(box => {
    detach.current?.()
    detach.current = box && typeof ResizeObserver !== 'undefined' ? attachSlidingIndicator(box, selector) : null
  }, [selector])
}
