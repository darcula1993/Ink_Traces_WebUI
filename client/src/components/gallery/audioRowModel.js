// UI-W1-TASKS-20261203: pure helpers of the audio row card (Node-testable).
import { ACTIVE_STATUSES } from './taskModel.js'

export function formatClock(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return '--:--'
  const whole = Math.floor(value)
  const minutes = Math.floor(whole / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return `${minutes}:${rest}`
}

// What the row can do with its audio: 'play' | 'pcm' | 'none' (deleted, trashed, failed, in progress).
export function audioRowPlayback(item, trash = false) {
  if (!item || item.type !== 'audio' || !item.audio || item.resultDeleted || trash || item.deletedAt) return 'none'
  if (ACTIVE_STATUSES.has(item.status)) return 'none'
  return item.isPcmAudio ? 'pcm' : 'play'
}
