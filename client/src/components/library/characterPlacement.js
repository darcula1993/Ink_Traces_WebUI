// UI-W2-FOLLOWUPS-20261203: pure (node-testable) wording helpers for “加入角色卡…” (batch) and “设为角色声音…”.
// They only predict what the server will do so the dialog can say it up front; the server
// (POST /api/characters/<id>/images | /voice-audio, user rule 2026-11-22) stays the authority:
//   - already referenced by this card            → nothing happens ('already')
//   - already in 「角色卡 / <this card>」 folder   → only referenced, not moved ('stays')
//   - in 生成历史, another card's folder, or used by another card → hard-link copy, original stays ('copy')
//   - root / user folder                           → moved into 「角色卡 / <name>」 ('move')
import { characterFolderIds, generatedFolderIds, mediaFolderId } from './mediaLibrary.js'
import { CHARACTER_IMAGE_LIMIT, CHARACTER_VOICE_MAX_SECONDS } from '../../lib/characterRules.js'

const mediaIdOf = ref => ref?.media_id ?? ref?.asset_id ?? null
export const characterImageIds = character => new Set((character?.images || []).map(mediaIdOf).filter(Boolean))
export const characterVoiceId = character => (character?.voice?.type === 'audio' ? mediaIdOf(character.voice) : null)
const ownFolderId = (folders, character) => (folders || []).find(f => f.system_key === `character:${character?.id}`)?.id ?? null

export function characterPlacement(item, character, { folders = [], characters = [], role = 'image' } = {}) {
  if (!item || !character) return 'move'
  const already = role === 'voice' ? characterVoiceId(character) === item.id : characterImageIds(character).has(item.id)
  if (already) return 'already'
  const fid = mediaFolderId(item)
  if (fid != null && fid === ownFolderId(folders, character)) return 'stays'
  if (fid === undefined || generatedFolderIds(folders).has(fid) || characterFolderIds(folders).has(fid)) return 'copy'
  const usedElsewhere = characters.some(other => other.id !== character.id
    && (characterImageIds(other).has(item.id) || characterVoiceId(other) === item.id))
  return usedElsewhere ? 'copy' : 'move'
}

/**
 * Plan for adding library images to one card. `blocked` items can't be added (used as this card's voice);
 * `limitExceeded` is true when the new items would pass CHARACTER_IMAGE_LIMIT (server rejects past it).
 */
export function characterImagePlan(items, character, ctx = {}) {
  const images = (items || []).filter(item => item?.kind === 'image')
  const skippedNonImage = (items || []).length - images.length
  const voiceId = characterVoiceId(character)
  const plan = { add: [], already: [], blocked: [], skippedNonImage, counts: { move: 0, copy: 0, stays: 0 } }
  for (const item of images) {
    if (voiceId && voiceId === item.id) { plan.blocked.push(item); continue }
    const placement = characterPlacement(item, character, ctx)
    if (placement === 'already') { plan.already.push(item); continue }
    plan.add.push({ item, placement })
    plan.counts[placement] += 1
  }
  const current = (character?.images || []).length
  plan.left = Math.max(0, CHARACTER_IMAGE_LIMIT - current)
  plan.limitExceeded = plan.add.length > plan.left
  return plan
}

export function describeImagePlan(plan, name = '角色名') {
  if (!plan) return ''
  const parts = []
  if (plan.counts.move) parts.push(`${plan.counts.move} 张从当前文件夹移入「角色卡 / ${name}」`)
  if (plan.counts.copy) parts.push(`${plan.counts.copy} 张在生成历史或其他角色卡中，将硬链接复制一份独立素材，原素材保留`)
  if (plan.counts.stays) parts.push(`${plan.counts.stays} 张已在「角色卡 / ${name}」文件夹，只加为参考图`)
  if (plan.already.length) parts.push(`${plan.already.length} 张已是该角色卡的参考图，不会重复加入`)
  if (plan.blocked.length) parts.push(`${plan.blocked.length} 个素材已用作该角色卡的声音，不能再作参考图`)
  if (plan.skippedNonImage) parts.push(`${plan.skippedNonImage} 个非图片素材将跳过`)
  return parts.join('；')
}

// Wording for 设为角色声音 on one card; `error` blocks the confirm button.
export function characterVoicePlan(item, character, ctx = {}) {
  if (!item || item.kind !== 'audio') return { error: '只有音频素材可以设为角色声音' }
  if (!character) return { error: '请选择一个角色卡' }
  if (characterImageIds(character).has(item.id)) return { error: '该素材已用作这个角色卡的参考图，不能同时作为声音' }
  const placement = characterPlacement(item, character, { ...ctx, role: 'voice' })
  if (placement === 'already') return { placement, already: true, error: `已是角色卡“${character.name}”的声音，无需重复设置` }
  const duration = Number(item.duration_seconds ?? item.duration)
  if (Number.isFinite(duration) && duration > CHARACTER_VOICE_MAX_SECONDS) return { error: `参考音频不能超过 ${CHARACTER_VOICE_MAX_SECONDS} 秒（当前 ${duration.toFixed(1)} 秒）` }
  const replaces = characterVoiceId(character) ? (character.voice.name || '原参考音频') : ''
  return { placement, replaces, error: '' }
}

export function describeVoicePlan(plan, name = '角色名') {
  if (!plan || plan.error) return plan?.error || ''
  const where = plan.placement === 'copy'
    ? `这段音频在生成历史或其他角色卡中：将硬链接复制一份独立素材放入「角色卡 / ${name}」，原素材保留`
    : plan.placement === 'stays'
      ? `这段音频已在「角色卡 / ${name}」文件夹，只设为声音`
      : `这段音频将从当前文件夹移入「角色卡 / ${name}」`
  return plan.replaces ? `${where}；将替换现有声音“${plan.replaces}”，原声音素材移回根目录（不删除）` : where
}
