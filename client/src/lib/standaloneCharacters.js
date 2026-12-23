// Unified @ character-card insertion for standalone Image / Video / Audio workspaces.
// Reuses canvasCharacters.js prompt-block rules and v2.5.3 canonical `/api/canvas/media/<id>`
// zero-copy direct library references so Canvas and standalone subpages stay 1:1 in behavior.
import {
  characterUsage,
  characterLines,
  writeCharacterLines,
  hasCharacterInBlock,
} from './canvasCharacters.js'
import { imageCapabilities } from './imageGenerationRules.js'
import { usesAdaptiveVideoFrames, videoCapabilities } from './videoGenerationRules.js'
import { KLING_45, audioCapabilities } from './generationSettings.js'
import {
  libraryItemToImageReference,
  libraryItemToVideoImageReference,
  libraryItemToVideoAudioReference,
  libraryItemToAudioToolReference,
} from './referenceMedia.js'

const HEX_ID = /^[0-9a-f]{32}$/
const CARET = '\u0001'

function canonicalMediaId(entry) {
  const candidate = entry?.media_id || entry?.asset_id || entry?.id || ''
  return typeof candidate === 'string' && HEX_ID.test(candidate) ? candidate : ''
}

function toLibraryItemWrapper(entry, kind) {
  const id = canonicalMediaId(entry)
  if (!id) return null
  const url = `/api/canvas/media/${id}`
  return {
    media_id: id,
    thumbnail_url: kind === 'image' ? `${url}/thumbnail` : null,
    asset: {
      id,
      kind,
      url,
      thumbnail_url: kind === 'image' ? `${url}/thumbnail` : null,
      name: entry?.name || (kind === 'audio' ? 'voice.wav' : 'character.png'),
      mime_type: entry?.mime_type || (kind === 'audio' ? 'audio/wav' : 'image/png'),
      width: entry?.width,
      height: entry?.height,
      duration_seconds: entry?.duration,
    },
  }
}

function matchesMediaId(ref, id) {
  if (!ref || !id) return false
  const canonicalUrl = `/api/canvas/media/${id}`
  return ref.mediaId === id || ref.preview === canonicalUrl || ref.url === canonicalUrl
}

function finalizeBlockPrompt(rawPrompt, caret, characterName, lines) {
  const safePrompt = String(rawPrompt || '')
  const start = Math.max(0, Math.min(Number(caret?.start) || 0, safePrompt.length))
  const end = Math.max(start, Math.min(Number(caret?.end) || start, safePrompt.length))
  const withCaret = `${safePrompt.slice(0, start)}${characterName}${CARET}${safePrompt.slice(end)}`
  let nextPrompt = writeCharacterLines(withCaret, characterName, lines)
  const cursorIndex = nextPrompt.indexOf(CARET)
  if (cursorIndex >= 0) {
    nextPrompt = nextPrompt.slice(0, cursorIndex) + nextPrompt.slice(cursorIndex + 1)
    return { prompt: nextPrompt, cursor: cursorIndex }
  }
  return { prompt: nextPrompt, cursor: nextPrompt.length }
}

export function applyStandaloneCharacterInsert({
  appMode,
  character,
  caret,
  imageTab = null,
  videoTab = null,
  audioForm = null,
  imageProvider = 'ark',
  imageModel = '',
  videoProvider = 'ark',
  videoModel = '',
  audioModel = 'seed-audio-1.0',
  makeUid,
}) {
  if (!character || !['image', 'video', 'audio'].includes(appMode)) {
    return { ok: false, error: '角色卡已不在角色卡库中，请重新选择' }
  }

  const currentPrompt = appMode === 'image'
    ? String(imageTab?.prompt || '')
    : appMode === 'video'
      ? String(videoTab?.prompt || '')
      : String(audioForm?.prompt || '')

  // Re-mentioning a character already defined in the leading 【人物】 block inserts plain name only.
  if (hasCharacterInBlock(currentPrompt, character.name)) {
    const start = Math.max(0, Math.min(Number(caret?.start) || 0, currentPrompt.length))
    const end = Math.max(start, Math.min(Number(caret?.end) || start, currentPrompt.length))
    const prompt = `${currentPrompt.slice(0, start)}${character.name}${currentPrompt.slice(end)}`
    const cursor = start + character.name.length
    if (appMode === 'audio') return { ok: true, prompt, cursor, formPatch: { prompt } }
    return { ok: true, prompt, cursor, tabPatch: { prompt } }
  }

  const usage = characterUsage(appMode, character)
  const kind = character.kind || 'character'

  if (appMode === 'image') {
    if (!usage.images.length && !usage.description) {
      return { ok: false, error: `角色卡“${character.name}”没有可用于图片生成的参考图或描述` }
    }
    const existing = Array.isArray(imageTab?.uploadedImages) ? imageTab.uploadedImages : []
    const additions = []
    for (const img of usage.images) {
      const id = canonicalMediaId(img)
      if (!id) return { ok: false, error: `角色卡“${character.name}”存在无效的参考图素材编号，无法插入` }
      if (existing.some(ref => matchesMediaId(ref, id)) || additions.some(ref => matchesMediaId(ref, id))) continue
      const built = libraryItemToImageReference(toLibraryItemWrapper(img, 'image'), makeUid)
      if (!built) return { ok: false, error: `角色卡“${character.name}”的参考图无法解析，未插入` }
      additions.push(built)
    }
    const maxRefs = imageCapabilities(imageProvider, imageModel).maxReferences
    if (existing.length + additions.length > maxRefs) {
      return {
        ok: false,
        error: `角色卡“${character.name}”需要 ${additions.length} 张参考图，超出上限（当前已有 ${existing.length} 张，最多 ${maxRefs} 张）`,
      }
    }
    const nextImages = [...existing, ...additions]
    const imageTokens = usage.images.map(img => {
      const id = canonicalMediaId(img)
      const idx = nextImages.findIndex(ref => matchesMediaId(ref, id))
      return `@图片${idx + 1}`
    })
    const lines = characterLines(character.name, { imageTokens, description: usage.description, kind })
    const { prompt, cursor } = finalizeBlockPrompt(currentPrompt, caret, character.name, lines)
    return {
      ok: true,
      prompt,
      cursor,
      tabPatch: { prompt, uploadedImages: nextImages },
    }
  }

  if (appMode === 'video') {
    if (!usage.images.length && !usage.voice && !usage.description) {
      return { ok: false, error: `角色卡“${character.name}”没有可用于视频生成的参考素材或描述` }
    }
    const mode = videoTab?.mode || 'reference'
    if (mode === 'keyframe') {
      if (usage.voice) {
        if (videoModel === KLING_45) return { ok: false, error: `Kling 4.5 不支持音频参考，不能插入带声音的角色卡“${character.name}”` }
        return { ok: false, error: `首尾帧模式不支持音频参考，请切换为「全能参考」模式后再插入角色卡“${character.name}”` }
      }
      let nextFirst = videoTab?.firstFrame || null
      let nextLast = videoTab?.lastFrame || null
      const imageTokens = []
      for (const img of usage.images) {
        const id = canonicalMediaId(img)
        if (!id) return { ok: false, error: `角色卡“${character.name}”存在无效的参考图素材编号，无法插入` }
        if (matchesMediaId(nextFirst, id)) {
          imageTokens.push('@图片1')
          continue
        }
        if (matchesMediaId(nextLast, id)) {
          imageTokens.push('@图片2')
          continue
        }
        const built = libraryItemToVideoImageReference(toLibraryItemWrapper(img, 'image'), makeUid)
        if (!built) return { ok: false, error: `角色卡“${character.name}”的参考图无法解析，未插入` }
        if (!nextFirst) {
          nextFirst = built
          imageTokens.push('@图片1')
        } else if (!nextLast) {
          nextLast = built
          imageTokens.push('@图片2')
        } else {
          if (videoModel === KLING_45) return { ok: false, error: `Kling 4.5 最多使用 2 张图片，放不下角色卡“${character.name}”的参考图` }
          return { ok: false, error: `首尾帧模式最多 2 张图片，请切换为「全能参考」模式后再插入角色卡“${character.name}”` }
        }
      }
      const lines = characterLines(character.name, { imageTokens, description: usage.description, kind })
      const { prompt, cursor } = finalizeBlockPrompt(currentPrompt, caret, character.name, lines)
      return {
        ok: true,
        prompt,
        cursor,
        tabPatch: {
          prompt,
          firstFrame: nextFirst,
          lastFrame: nextLast,
          ...(usesAdaptiveVideoFrames(videoModel) && (nextFirst || nextLast) ? { ratio: 'adaptive' } : {}),
        },
      }
    }

    const existingImages = Array.isArray(videoTab?.refImages) ? videoTab.refImages : []
    const existingAudios = Array.isArray(videoTab?.refAudios) ? videoTab.refAudios : []
    const addedImages = []
    for (const img of usage.images) {
      const id = canonicalMediaId(img)
      if (!id) return { ok: false, error: `角色卡“${character.name}”存在无效的参考图素材编号，无法插入` }
      if (existingImages.some(ref => matchesMediaId(ref, id)) || addedImages.some(ref => matchesMediaId(ref, id))) continue
      const built = libraryItemToVideoImageReference(toLibraryItemWrapper(img, 'image'), makeUid)
      if (!built) return { ok: false, error: `角色卡“${character.name}”的参考图无法解析，未插入` }
      addedImages.push(built)
    }

    const addedAudios = []
    const voiceId = usage.voice ? canonicalMediaId(character.voice) : ''
    if (usage.voice) {
      if (!voiceId) return { ok: false, error: `角色卡“${character.name}”存在无效的参考音频素材编号，无法插入` }
      if (!existingAudios.some(ref => matchesMediaId(ref, voiceId))) {
        const builtVoice = libraryItemToVideoAudioReference(toLibraryItemWrapper(character.voice, 'audio'), makeUid)
        if (!builtVoice) return { ok: false, error: `角色卡“${character.name}”的参考音频无法解析，未插入` }
        addedAudios.push(builtVoice)
      }
    }

    const caps = videoCapabilities(videoModel, videoProvider)
    if (caps) {
      if (existingImages.length + addedImages.length > caps.maxRefImages) {
        return {
          ok: false,
          error: `角色卡“${character.name}”需要 ${addedImages.length} 张参考图，超出模型上限（当前已有 ${existingImages.length} 张，最多 ${caps.maxRefImages} 张）`,
        }
      }
      if (existingAudios.length + addedAudios.length > caps.maxRefAudios) {
        return {
          ok: false,
          error: `角色卡“${character.name}”需要 1 段参考音频，超出模型上限（当前已有 ${existingAudios.length} 段，最多 ${caps.maxRefAudios} 段）`,
        }
      }
    }

    const nextRefImages = [...existingImages, ...addedImages]
    const nextRefAudios = [...existingAudios, ...addedAudios]
    const imageTokens = usage.images.map(img => {
      const id = canonicalMediaId(img)
      const idx = nextRefImages.findIndex(ref => matchesMediaId(ref, id))
      return `@图片${idx + 1}`
    })
    const audioToken = usage.voice
      ? `@音频${nextRefAudios.findIndex(ref => matchesMediaId(ref, voiceId)) + 1}`
      : null
    const lines = characterLines(character.name, { imageTokens, audioToken, description: usage.description, kind })
    const { prompt, cursor } = finalizeBlockPrompt(currentPrompt, caret, character.name, lines)
    return {
      ok: true,
      prompt,
      cursor,
      tabPatch: { prompt, refImages: nextRefImages, refAudios: nextRefAudios },
    }
  }

  // Standalone Audio: voice only (exact parity with Canvas audio generation nodes).
  if (!usage.voice) {
    return { ok: false, error: `角色卡“${character.name}”没有参考音频，音频生成只使用角色卡声音` }
  }
  const refs = Array.isArray(audioForm?.references) ? audioForm.references : []
  if (refs.some(ref => ref?.kind === 'image')) {
    return { ok: false, error: '当前已有图片参考，图片参考与音频参考不能混用，请先移除参考图后再插入角色卡' }
  }
  const voiceId = canonicalMediaId(character.voice)
  if (!voiceId) {
    return { ok: false, error: `角色卡“${character.name}”存在无效的参考音频素材编号，无法插入` }
  }
  const existingAudioRefs = refs.filter(ref => ref?.kind === 'audio')
  const alreadyAttached = existingAudioRefs.some(ref => matchesMediaId(ref, voiceId))
  const caps = audioCapabilities(audioModel)
  const speakerOffset = audioForm?.speaker ? 1 : 0
  if (!alreadyAttached && existingAudioRefs.length + speakerOffset + 1 > caps.maxAudioReferences) {
    return {
      ok: false,
      error: `角色卡“${character.name}”需要 1 段参考音频，超出当前模型上限（最多 ${caps.maxAudioReferences} 段音频参考）`,
    }
  }
  let nextReferences = refs
  if (!alreadyAttached) {
    const builtVoice = libraryItemToAudioToolReference(toLibraryItemWrapper(character.voice, 'audio'), makeUid)
    if (!builtVoice) return { ok: false, error: `角色卡“${character.name}”的参考音频无法解析，未插入` }
    nextReferences = [...refs, builtVoice]
  }
  const nextAudioRefs = nextReferences.filter(ref => ref?.kind === 'audio')
  const voicePos = nextAudioRefs.findIndex(ref => matchesMediaId(ref, voiceId))
  const audioToken = `@音频${voicePos + speakerOffset + 1}`
  const lines = characterLines(character.name, { audioToken, kind })
  const { prompt, cursor } = finalizeBlockPrompt(currentPrompt, caret, character.name, lines)
  return {
    ok: true,
    prompt,
    cursor,
    formPatch: {
      prompt,
      referenceMode: 'audio',
      references: nextReferences,
    },
  }
}
