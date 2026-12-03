// Per-node interface selection (user decision 2026-11-13): no project default.
// New generation nodes are preselected with the interface last chosen for the
// same node type; the first time BytePlus (audio: Cupsy) is used.
export const GENERATION_KINDS = ['image', 'video', 'audio']
export const FIRST_ADAPTER = { image: 'ark', video: 'ark', audio: 'cupsy' }

export const toSelection = option => option ? { provider: option.provider, profile_id: option.profile_id || null } : null
export const selectionKey = choice => choice ? `${choice.provider}:${choice.profile_id || ''}` : 'none'
export const selectionOptionId = choice => choice ? (choice.profile_id ? `profile:${choice.profile_id}` : choice.provider) : ''

export function selectedProvider(capabilities, choice, kind) {
  if (!choice) return null
  const options = capabilities?.[kind] || []
  const exact = options.find(p => p.provider === choice.provider && (p.profile_id || null) === (choice.profile_id || null))
  if (exact) return exact
  if (!choice.profile_id) {
    return options.find(p => p.provider === choice.provider && p.source_key === `config:${kind}:${choice.provider}`) || null
  }
  return null
}

export const nodeProvider = (capabilities, node) => selectedProvider(capabilities, node?.providerSelection, node?.type)

// Remembered choice when still available, else the first available option of the
// type's first-time adapter, else the first available option, else null.
export function defaultProviderSelection(capabilities, kind, preferences) {
  if (!GENERATION_KINDS.includes(kind)) return null
  const remembered = selectedProvider(capabilities, preferences?.[kind], kind)
  if (remembered) return toSelection(remembered)
  const options = capabilities?.[kind] || []
  // The user-chosen "默认配置" applies only while the user has no remembered choice for this type.
  if (!preferences?.[kind]) { const first = options.find(p => p.is_default && p.profile_id); if (first) return toSelection(first) }
  return toSelection(options.find(p => p.provider === FIRST_ADAPTER[kind]) || options[0])
}

// Keep only well-formed per-type entries; anything else is ignored rather than trusted.
export function normalizeProviderPreferences(value) {
  const result = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result
  for (const kind of GENERATION_KINDS) {
    const item = value[kind]
    if (item && typeof item === 'object' && typeof item.provider === 'string' && (item.profile_id == null || typeof item.profile_id === 'string')) result[kind] = { provider: item.provider, profile_id: item.profile_id || null }
  }
  return result
}

// Copies of generation nodes always carry a concrete selection: an existing one is
// kept as is; a legacy node without one receives the current preselection.
export function withProviderSelection(node, selectionFor) {
  if (!GENERATION_KINDS.includes(node?.type) || node.providerSelection) return node
  const selection = selectionFor?.(node.type)
  return selection ? { ...node, providerSelection: selection } : node
}

// UI-W1-CANVAS-20261203 (user 2026-12-03): within one canvas a new generation node first follows the provider
// used most recently on that canvas (when that provider serves the node's type), else the type's remembered choice.
// "Most recent" = the latest explicit choice this session (entry) unless a newer task was submitted since, else the
// provider of the canvas node with the newest task. Existing nodes are never changed.
const taskNumber = node => { const id = Number(node?.task?.id); return Number.isFinite(id) && id > 0 ? id : 0 }
export function latestCanvasTaskSelection(document) {
  let best = null
  for (const node of document?.nodes || []) {
    if (!GENERATION_KINDS.includes(node?.type) || !node.providerSelection?.provider) continue
    const id = taskNumber(node)
    if (id && (!best || id > best.taskId)) best = { taskId: id, selection: node.providerSelection }
  }
  return best
}
export const canvasRecentEntry = (document, selection) => selection?.provider ? { selection: { provider: selection.provider, profile_id: selection.profile_id || null }, afterTaskId: latestCanvasTaskSelection(document)?.taskId || 0 } : null
export function recentCanvasSelection(document, entry) {
  const latest = latestCanvasTaskSelection(document)
  if (entry?.selection?.provider && (!latest || latest.taskId <= (entry.afterTaskId || 0))) return entry.selection
  return latest?.selection || null
}
// The recent provider resolved for `kind`: exact option, else the type's remembered option of the same provider,
// else that provider's default / config option for the type; null when the provider does not serve the type.
export function recentProviderSelection(capabilities, kind, recent, preferences) {
  if (!GENERATION_KINDS.includes(kind) || !recent?.provider) return null
  const exact = selectedProvider(capabilities, recent, kind)
  if (exact) return toSelection(exact)
  const remembered = selectedProvider(capabilities, preferences?.[kind], kind)
  if (remembered && remembered.provider === recent.provider) return toSelection(remembered)
  const options = (capabilities?.[kind] || []).filter(p => p.provider === recent.provider)
  return toSelection(options.find(p => p.is_default && p.profile_id) || options.find(p => p.source_key === `config:${kind}:${recent.provider}`) || options[0])
}
// Preferences for preselection on this canvas: the recent provider overrides each type it serves.
export function canvasProviderPreferences(capabilities, preferences, recent) {
  const result = { ...(preferences || {}) }
  for (const kind of GENERATION_KINDS) { const chosen = recentProviderSelection(capabilities, kind, recent, preferences); if (chosen) result[kind] = chosen }
  return result
}
