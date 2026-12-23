// UI-MOTION-20261223: the decorative half of the motion system (the other half is styles/motion.css).
// Everything here only plays an animation over a state that is already final, so if it does not run (reduced
// motion, old browser, hidden tab) the interface looks and behaves the same, just without the movement.

const EMPH = 'cubic-bezier(.16, 1, .3, 1)'

export const motionReduced = () => typeof window === 'undefined' || !window.matchMedia
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function play(element, keyframes, options) {
  if (!element?.animate || motionReduced() || document.hidden) return null
  return element.animate(keyframes, { duration: 260, easing: EMPH, fill: 'backwards', ...options })
}

// How something arrives: it fades in while a soft edge uncovers it from one side, or from the centre ("out"). A mask only
// changes the picture: every button is at its final place, at its final size and clickable from the first frame.
// (Moving or scaling shifts what is being clicked; clip-path makes the covered part ignore clicks.)
const LINE = side => `linear-gradient(to ${side}, #000 45%, transparent 55%)`
const COVER = {
  down: [LINE('bottom'), '160% 240%', '50% 62%', '50% 0%'],
  left: [LINE('left'), '240% 160%', '45% 50%', '100% 50%'],
  right: [LINE('right'), '240% 160%', '55% 50%', '0% 50%'],
  out: ['radial-gradient(farthest-side, #000 60%, transparent)', '105% 105%', '50% 50%', '50% 50%', '280% 280%'],
}
export const arrival = (from = 'down') => {
  if (!COVER[from]) return [{ opacity: 0 }, { opacity: 1 }]
  const [maskImage, start, startAt, endAt, end = start] = COVER[from], mask = { maskImage, maskRepeat: 'no-repeat', maskClip: 'no-clip' }
  return [{ ...mask, opacity: 0, maskSize: start, maskPosition: startAt }, { ...mask, opacity: 1, maskSize: end, maskPosition: endAt }]
}

// Elements arrive one after another. The delay is capped so a long list never keeps anyone waiting.
export function staggerIn(elements, { from = 'down', step = 24, limit = 14, duration = 320 } = {}) {
  [...elements].slice(0, limit).forEach((element, index) => play(element, arrival(from), { duration, delay: index * step }))
}

// ---- Media: a picture settles in when it has loaded, once per address, so scrolling back does not replay it. ----
const MEDIA = '.task-card-preview, .cv-node-media, .ul-card, .cl-image, .cv-tree-asset, .mts-card'
const FRESH = '[data-fresh-result]'
const seenMedia = new Set()

function revealMedia(event) {
  const media = event.target
  if (!(media instanceof HTMLImageElement) || !media.closest) return
  const host = media.closest(MEDIA)
  if (!host) return
  const fresh = media.closest(FRESH), key = media.currentSrc || media.src
  if (seenMedia.has(key) && !fresh) return
  if (seenMedia.size > 4000) seenMedia.clear()
  seenMedia.add(key)
  if (fresh) develop(media)
  else play(media, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' })
}

// A result that has just been generated "develops": bright and soft at first, then sharp.
export function develop(media) {
  return play(media, [
    { opacity: 0, filter: 'blur(18px) brightness(1.7) saturate(.5)', transform: 'scale(1.06)' },
    { opacity: 1, filter: 'blur(6px) brightness(1.18) saturate(.9)', transform: 'scale(1.02)', offset: .45 },
    { opacity: 1, filter: 'blur(0) brightness(1) saturate(1)', transform: 'none' },
  ], { duration: 900, easing: 'cubic-bezier(.3, .1, .2, 1)' })
}

// ---- Rim light: the border of a card catches the light where the pointer is. ----
const RIM = '.task-gallery-card, .ul-card, .cl-card'
let rimFrame = 0
function moveRim(event) {
  if (event.pointerType === 'touch') return
  const card = event.target.closest?.(RIM)
  if (!card) return
  const { clientX, clientY } = event
  cancelAnimationFrame(rimFrame)
  rimFrame = requestAnimationFrame(() => {
    const rect = card.getBoundingClientRect()
    card.style.setProperty('--rim-x', `${Math.round(clientX - rect.left)}px`)
    card.style.setProperty('--rim-y', `${Math.round(clientY - rect.top)}px`)
  })
}

// ---- Dialogs leave: React removes them at once, so an empty shell of the same size fades out in their place.
// No content is copied: nothing is announced twice, nothing can be clicked, and no text exists twice. ----
const SCRIMS = '.cv-studio-overlay, .cv-tpl-overlay, .ca-overlay, .cv-seq-overlay, .cv-ep-overlay, .ink-confirm-backdrop,'
  + ' .cv-media-overlay, .cv-compare-overlay, .cv-vs-overlay, .cv-editor-backdrop, .ul-overlay:not(.is-embedded),'
  + ' .cv-project-overview-backdrop, .cv-project-bulk-confirm-backdrop, .cv-ledger-backdrop, .ie-overlay,'
  + ' .provider-settings-backdrop, .cv-rail-panel-shell.is-floating'
const SHELL = ['background', 'border', 'borderRadius', 'boxShadow']
const open = new Map()

function measure(entry) {
  const rect = entry.panel.getBoundingClientRect()
  if (rect.width) entry.rect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

function track(scrim, sizes) {
  if (open.has(scrim)) return
  const bare = scrim.matches('.cv-rail-panel-shell'), panel = bare ? scrim.firstElementChild : scrim.querySelector('[role=dialog], [role=alertdialog]') || scrim.firstElementChild
  if (!panel) return
  const style = getComputedStyle(panel), entry = { panel, bare, rect: null, since: performance.now(), scrim: bare ? '' : getComputedStyle(scrim).backgroundColor, shell: Object.fromEntries(SHELL.map(name => [name, style[name]])) }
  open.set(scrim, entry)
  sizes.observe(panel)
  panel.addEventListener('animationend', event => { if (event.target === panel) measure(entry) })
}

function leave(entry) {
  // Swapping one dialog for another, or a loading placeholder for the real thing, is not "closing".
  const replaced = [...open.values()].some(other => !other.bare)
  if (motionReduced() || document.hidden || !entry.rect || performance.now() - entry.since < 160 || (replaced && !entry.bare)) return
  const ghost = document.createElement('div'), panel = document.createElement('div')
  ghost.className = 'motion-ghost'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.backgroundColor = entry.scrim
  Object.assign(panel.style, entry.shell, { position: 'absolute', left: `${entry.rect.left}px`, top: `${entry.rect.top}px`, width: `${entry.rect.width}px`, height: `${entry.rect.height}px` })
  ghost.append(panel)
  document.body.append(ghost)
  play(panel, [{ opacity: .9, transform: 'none' }, { opacity: 0, transform: entry.bare ? 'translateX(-10px)' : 'scale(.98) translateY(6px)' }], { duration: 140, easing: 'ease-out', fill: 'both' })
  const fade = play(ghost, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'both' })
  const remove = () => ghost.remove()
  if (fade) fade.finished.then(remove, remove)
  else remove()
}

let installed = false
export function installMotion() {
  if (installed || typeof window === 'undefined' || !window.MutationObserver || !window.ResizeObserver) return
  installed = true
  document.addEventListener('load', revealMedia, true)
  document.addEventListener('pointermove', moveRim, { passive: true })
  const sizes = new ResizeObserver(entries => {
    for (const { target } of entries) for (const entry of open.values()) if (entry.panel === target) measure(entry)
  })
  window.addEventListener('resize', () => requestAnimationFrame(() => open.forEach(measure)))
  new MutationObserver(records => {
    for (const [scrim, entry] of open) if (!scrim.isConnected) { open.delete(scrim); sizes.unobserve(entry.panel); leave(entry) }
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1 || !node.isConnected) continue
      if (node.matches(SCRIMS)) track(node, sizes)
      else if (node.firstElementChild) node.querySelectorAll(SCRIMS).forEach(scrim => track(scrim, sizes))
    }
  }).observe(document.body, { childList: true, subtree: true })
}
