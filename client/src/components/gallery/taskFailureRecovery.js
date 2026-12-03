// UI-W1-TASKS-20261203 (I-03): the task center explains a failed task the same way the canvas
// properties panel does. Same sources as the canvas: decodeProviderError (strict whitelist, never
// guesses for result_unknown / timeouts / 5xx), the server failure class (taskFailure) and the
// sanitized raw error. Pure and Node-testable; nothing here submits or retries a task.
import { decodeProviderError, sanitizeErrorText } from '../../lib/providerErrorHints.js'
import { formatTaskError, taskFailure } from '../../lib/canvasTaskEcho.js'

// Live canvas origin of a task (project / workflow / node still exist), else null.
export function canvasReturnTarget(item) {
  const src = item?.canvasSource
  if (!src || !src.workflow_id || src.workflow_deleted || src.project_deleted) return null
  return {
    projectId: src.project_id,
    workflowId: src.workflow_id,
    nodeId: src.node_deleted ? undefined : src.node_id,
    projectName: src.project_name,
    workflowName: src.workflow_name,
    nodeLabel: src.node_label,
  }
}

const FIELD_LABELS = Object.freeze({ ratio: '画幅', duration: '时长', resolution: '分辨率', model: '模型', provider: '接口', references: '参考素材' })

// Human text for a quick-fix patch, e.g. "画幅 → adaptive" (shown in the reuse confirmation).
export function quickFixSummary(quickFix) {
  if (!quickFix?.patch) return ''
  return Object.entries(quickFix.patch)
    .map(([field, value]) => `${FIELD_LABELS[field] || field} → ${value === -1 ? 'Auto (-1)' : String(value)}`)
    .join('，')
}

// UI-W2-FOLLOWUPS: whitelist of task params a quick fix may override when the task is loaded back
// into a standalone tool (App.jsx handleLoadTask). Only plain values; unknown keys are dropped so a
// patch can never smuggle provider / profile / reference changes. Image forms call it aspect_ratio.
const PATCHABLE_PARAMS = Object.freeze({
  video: Object.freeze(['ratio', 'duration', 'resolution']),
  image: Object.freeze(['aspect_ratio', 'resolution']),
})

export function sanitizeTaskParamsPatch(patch, taskType) {
  const allowed = PATCHABLE_PARAMS[taskType]
  if (!allowed || !patch || typeof patch !== 'object') return {}
  const out = {}
  for (const [rawKey, value] of Object.entries(patch)) {
    const key = taskType === 'image' && rawKey === 'ratio' ? 'aspect_ratio' : rawKey
    if (!allowed.includes(key)) continue
    if (typeof value === 'number' ? Number.isFinite(value) : (typeof value === 'string' && value.trim())) out[key] = value
  }
  return out
}

export function describeTaskParamsPatch(patch) {
  const normalized = Object.fromEntries(Object.entries(patch || {}).map(([key, value]) => [key === 'aspect_ratio' ? 'ratio' : key, value]))
  return quickFixSummary({ patch: normalized })
}

/**
 * @returns {null | {
 *   title: string, hint: string, category: string, resultUnknown: boolean,
 *   decoded: ReturnType<typeof decodeProviderError>, rawError: string,
 *   canvasTarget: ReturnType<typeof canvasReturnTarget>, canReuse: boolean,
 * }}
 */
export function taskFailureRecovery(item, { trash = false } = {}) {
  if (!item || item.status !== 'failed') return null
  const source = item.source || {}
  const resultUnknown = Boolean(item.resultUnknown)
  const failureClass = taskFailure(source.failure, { resultUnknown, status: item.status })
  const params = item.params || {}
  const decoded = decodeProviderError(item.error, {
    resultUnknown,
    status: item.status,
    failureCategory: failureClass?.category || '',
    nodeType: item.type,
    ratio: params.ratio ?? params.aspect_ratio,
    params,
  })
  return {
    title: resultUnknown ? '结果未知，可能已计费' : (failureClass?.label || '生成失败'),
    hint: failureClass?.hint || '',
    category: failureClass?.category || '',
    resultUnknown,
    decoded,
    rawError: sanitizeErrorText(formatTaskError(item.error) || ''),
    canvasTarget: canvasReturnTarget(item),
    canReuse: item.kind === 'history' && !trash && item.type !== 'layer',
  }
}
