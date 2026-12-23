import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { arrival, play, staggerIn } from './motion.js'

// UI-MOTION-20261223: hooks that animate what has just arrived. They only compare keys and play an animation over
// the already rendered result; none of them changes data, layout or focus.

// What changed between two renders of a list: a different page of items ("page"), a few new ones on top ("top"),
// or nothing worth showing (items removed, reordered, appended below, or back after a moment's absence: `seen`).
export function listArrival(before, after, seen = new Set()) {
  if (!after.length) return { kind: 'none', keys: [] }
  const known = new Set(before), keys = after.filter(key => !known.has(key))
  if (!keys.length) return { kind: 'none', keys }
  if (!before.length || keys.length > after.length / 2 && !known.has(after[0])) return { kind: 'page', keys }
  const top = after.slice(0, after.findIndex(key => known.has(key)))
  return top.length && top.length <= 4 && !top.some(key => seen.has(key)) ? { kind: 'top', keys: top } : { kind: 'none', keys: [] }
}

export function useListArrivals(ref, keys, selector = ':scope > *') {
  const before = useRef([]), seen = useRef(new Set())
  useLayoutEffect(() => {
    const change = listArrival(before.current, keys, seen.current)
    before.current = keys
    if (seen.current.size > 2000) seen.current.clear()
    for (const key of keys) seen.current.add(key)
    if (change.kind === 'none' || !ref.current) return
    const items = [...ref.current.querySelectorAll(selector)]
    if (change.kind === 'page') staggerIn(items)
    // Long lists only render a window of cards; its index says whether the new ones are on screen at all.
    else items.filter((item, index) => Number(item.dataset.windowCard ?? index) < change.keys.length).forEach(item => play(item, arrival('out'), { duration: 420 }))
  }, [keys.join('|')])
}

// Canvas parts (nodes, connections). The first set of a scope is what was opened, not something that arrived; a
// large change (paste, template of many nodes) is left alone too.
export function useArrivals(scope, ids, enter, { limit = 24 } = {}) {
  const known = useRef({ scope: null, ids: new Set() })
  useLayoutEffect(() => {
    if (scope == null) { known.current = { scope: null, ids: new Set() }; return }
    if (known.current.scope !== scope) { known.current = { scope, ids: new Set(ids) }; return }
    const fresh = ids.filter(id => !known.current.ids.has(id))
    if (!fresh.length) return
    fresh.forEach(id => known.current.ids.add(id))
    if (fresh.length <= limit) fresh.forEach(enter)
  }, [scope, ids])
}

// True for a few seconds after a running task turned into a result, so the picture can "develop" once.
export function useFreshResult(running, done) {
  const was = useRef(running), [fresh, setFresh] = useState(false)
  useLayoutEffect(() => {
    if (was.current && !running && done) setFresh(true)
    was.current = running
  }, [running, done])
  useEffect(() => {
    if (!fresh) return undefined
    const timer = setTimeout(() => setFresh(false), 4000)
    return () => clearTimeout(timer)
  }, [fresh])
  return fresh
}

// Panel content for another node, or another tab of a panel, fades over instead of jumping.
export function useEnterOnChange(ref, key) {
  const last = useRef(key)
  useLayoutEffect(() => {
    if (last.current === key) return
    last.current = key
    play(ref.current, [{ opacity: .2 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' })
  }, [key])
}

// Tool pages: the columns of the new page unfold from the side its tab is on, one after another. `fadeOnly` is for
// phones and tablets, whose pages hold fixed bars that clipping their parent would cut off.
export function usePageEnter(ref, page, order, fadeOnly = false) {
  const last = useRef(page)
  useLayoutEffect(() => {
    const from = order.indexOf(last.current), to = order.indexOf(page)
    if (last.current === page) return
    last.current = page
    const columns = [...(ref.current?.children || [])].filter(item => !item.matches('[role=separator], [role=dialog]'))
    staggerIn(columns, { from: fadeOnly ? 'none' : to >= from ? 'left' : 'right', step: 30, duration: 300 })
  }, [page])
}
