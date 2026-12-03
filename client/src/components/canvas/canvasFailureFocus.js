// UI-W2-FOLLOWUPS-20261203: "回到画布节点" from the task center hands the failed task over to the canvas
// properties panel, so its failure explanation stays readable even when that task is no longer the node's
// latest task (the node was regenerated since). In-memory only, one focus at a time; nothing here submits,
// retries or edits a node. The panel decides what to render via historicalFailureFor().
import { useSyncExternalStore } from 'react'
import { decodeProviderError, sanitizeErrorText } from '../../lib/providerErrorHints.js'
import { formatTaskError, taskFailure } from '../../lib/canvasTaskEcho.js'

let focus = null
const listeners = new Set()
const emit = () => { for (const listener of listeners) listener() }

export function focusCanvasTaskFailure({ workflowId, nodeId, task } = {}) {
  if (!nodeId || !task || task.id == null || task.status !== 'failed') return false
  focus = {
    workflowId: workflowId || null,
    nodeId: String(nodeId),
    task: {
      id: Number(task.id),
      status: task.status,
      error: task.error ?? '',
      failure: task.failure ?? null,
      resultUnknown: Boolean(task.resultUnknown ?? task.result_unknown),
      params: task.params && typeof task.params === 'object' ? { ...task.params } : {},
    },
  }
  emit()
  return true
}

export function clearCanvasFailureFocus() {
  if (!focus) return
  focus = null
  emit()
}

export function getCanvasFailureFocus() { return focus }

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useCanvasFailureFocus() {
  return useSyncExternalStore(subscribe, getCanvasFailureFocus, getCanvasFailureFocus)
}

/**
 * The historical failure to show for `node`, or null when there is none or the node's current task already
 * is that task (the regular status section shows it then). `currentParams` / `ratio` describe the node as it
 * is now, so a quick fix is only offered when it would still change something.
 */
export function historicalFailureFor(focusValue, node, { currentParams = {}, ratio } = {}) {
  if (!focusValue || !node || String(node.id) !== focusValue.nodeId) return null
  const task = focusValue.task
  if (node.task?.id != null && Number(node.task.id) === task.id) return null
  const failureClass = taskFailure(task.failure, { resultUnknown: task.resultUnknown, status: task.status })
  const decoded = decodeProviderError(task.error, {
    resultUnknown: task.resultUnknown,
    status: task.status,
    failureCategory: failureClass?.category || '',
    nodeType: node.type,
    ratio: ratio ?? currentParams.ratio,
    params: currentParams,
  })
  return {
    taskId: task.id,
    resultUnknown: task.resultUnknown,
    title: task.resultUnknown ? '结果未知，可能已计费' : (failureClass?.label || '生成失败'),
    hint: failureClass?.hint || '',
    decoded,
    rawError: sanitizeErrorText(formatTaskError(task.error) || ''),
  }
}
