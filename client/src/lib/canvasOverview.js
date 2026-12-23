// CANVAS-OVERVIEW-20261222: read-only helpers for the canvas overview (display only; nothing here is saved).
import { isFailureTaskStatus, isGeneratingTaskStatus } from './taskStatus.js'

const GENERATION_TYPES = new Set(['image', 'video', 'audio'])
export const isGenerationNode = node => GENERATION_TYPES.has(node?.type)

// One state per node: the task in flight or failed wins over an older result that is still shown.
export function nodeResultState(node) {
  const status = node?.task?.status
  if (status && isGeneratingTaskStatus(status)) return 'busy'
  if (status && isFailureTaskStatus(status)) return 'failed'
  if (node?.asset?.url || !isGenerationNode(node)) return 'ready'
  return 'empty'
}

export function canvasTodo(nodes = []) {
  const todo = { failed: [], busy: [], empty: [], generation: 0, withResult: 0, finalized: 0 }
  for (const node of nodes) {
    if (node.finalized === true) todo.finalized += 1
    if (!isGenerationNode(node)) continue
    todo.generation += 1
    if (node.asset?.url) todo.withResult += 1
    const state = nodeResultState(node)
    if (state !== 'ready') todo[state].push(node)
  }
  return todo
}

// A source feeding many nodes (a character sheet used by every shot) hides the main line of the canvas.
export const CROWDED_TARGETS = 3
export function crowdedSources(edges = []) {
  const targets = new Map()
  for (const edge of edges) {
    if (!targets.has(edge.source)) targets.set(edge.source, new Set())
    targets.get(edge.source).add(edge.target)
  }
  return new Set([...targets].filter(([, set]) => set.size >= CROWDED_TARGETS).map(([source]) => source))
}
export const isQuietEdge = (edge, crowded, active) => crowded.has(edge.source) && !active.has(edge.source) && !active.has(edge.target)
