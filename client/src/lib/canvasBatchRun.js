// "运行所选节点": pick the selected generation nodes whose inputs are ready.
// Each one later becomes its own real task; nothing chains to downstream nodes.
import {resolveNodeInputs} from './canvasReferences.js'
import {BUSY_TASK_STATUSES} from './taskStatus.js'
import {estimateBytePlusVideoCost,estimateImageParamsCost,estimateSeedAudioCost} from './byteplusPricing.js'
import {videoDefaults,effectiveVideoModel,videoRatio,videoParameterError,videoModeError} from './videoGenerationRules.js'
import {audioCapabilities,canvasAudioParams,canvasAudioIssue} from './generationSettings.js'

const GENERATION = new Set(['image', 'video', 'audio'])
const BUSY = new Set(BUSY_TASK_STATUSES)

// Returns {known:true,min,max} or {known:false,reason}. Never a zero for unknown prices.
export function estimateNodeCost(node, provider, references = []) {
  if (node.type === 'image') {
    const image = estimateImageParamsCost({ provider, params: node.params || {}, references })
    return image.known ? { known: true, min: image.min, max: image.max, assumed: image.assumed } : { known: false, reason: image.reason }
  }
  if (node.type === 'audio') {
    const audio = estimateSeedAudioCost({ model: canvasAudioParams(node.params || {}, provider).model, referenceVideos: references.filter(asset => asset.kind === 'video') })
    return audio.known ? { known: true, min: audio.minimumCost, max: audio.maximumCost, assumed: !audio.lengthKnown } : { known: false, reason: 'Seed Audio 1.0 暂无价格资料' }
  }
  if (node.type !== 'video') return { known: false, reason: '非生成节点' }
  if (!provider) return { known: false, reason: '接口未配置' }
  const params = node.params || {}, model = effectiveVideoModel(params.model, provider.models)
  if (!provider.models?.some(item => item.id === model)) return { known: false, reason: '接口不支持此模型' }
  const ratio = videoRatio(model, params.video_mode, references.some(asset => asset.kind === 'image'), params.ratio || videoDefaults(model).ratio).value
  const adapter = provider.provider || provider.id
  const error = videoParameterError({ model, provider: adapter, ratio, resolution: params.resolution || '720p', duration: params.duration ?? videoDefaults(model).duration, outputFormat: params.output_format || 'mp4' })
  if (error) return { known: false, reason: error }
  const modeError = videoModeError(model, params.video_mode, references)
  if (modeError) return { known: false, reason: modeError }
  const videos = params.video_mode === 'keyframe' ? [] : references.filter(asset => asset.kind === 'video').map(asset => ({ ...asset, duration: Number(asset.duration) > 0 ? Number(asset.duration) : undefined }))
  const estimate = estimateBytePlusVideoCost({ model, provider: adapter, resolution: params.resolution || '720p', ratio, duration: params.duration ?? videoDefaults(model).duration, referenceVideos: videos })
  if (!estimate.known) return { known: false, reason: '当前分辨率暂无价格资料' }
  return { known: true, min: estimate.minimumCost, max: estimate.maximumCost, assumed: estimate.inputDurationAssumed || estimate.ratioAssumed }
}

// Reference videos whose length changes the estimate of the selected nodes. Canvas assets carry no
// length, so the caller reads it and passes it back as ``videoSeconds`` (url → seconds).
export function batchReferenceVideos(document, ids) {
  if (ids.length < 2) return []
  const videos = document.nodes.filter(node => ids.includes(node.id)
    && (node.type === 'audio' || (node.type === 'video' && node.params?.video_mode !== 'keyframe')))
    .flatMap(node => resolveNodeInputs(node, document.nodes, document.edges).assets)
    .filter(asset => asset.kind === 'video' && asset.url)
  return [...new Map(videos.map(asset => [asset.url, asset])).values()]
}

export function batchRunPlan(document, ids, { videoSeconds = {}, providerFor, isUnknownResult = () => false, isLocked = () => false }) {
  const ready = [], skipped = []
  for (const id of ids) {
    const node = document.nodes.find(item => item.id === id)
    if (!node || !GENERATION.has(node.type)) continue
    const provider = providerFor(node)
    let inputs = null
    const reason = (() => {
      if (isLocked(node.id) || BUSY.has(node.task?.status)) return node.task?.status === 'unknown' ? '上次提交结果未知，请先核查' : '任务进行中'
      if (isUnknownResult(node)) return '上次结果未知，可能已计费；请单独确认后再生成'
      if (!provider) return '未配置可用接口'
      inputs = resolveNodeInputs(node, document.nodes, document.edges)
      if (inputs.issues.length) return inputs.issues[0]
      if (!inputs.prompt) return '未填写提示词'
      if (node.type === 'audio') {
        const counts = {
          image: inputs.assets.filter(a => a.kind === 'image').length,
          video: inputs.assets.filter(a => a.kind === 'video').length,
          audio: inputs.assets.filter(a => a.kind === 'audio').length,
        }
        const issue = canvasAudioIssue(node.params || {}, counts, provider)
        if (issue) return issue
        const spec = audioCapabilities(canvasAudioParams(node.params || {}, provider).model)
        if (inputs.prompt.length > spec.maxPromptChars) return `音频提示词不能超过 ${spec.maxPromptChars} 个字符`
      }
      return null
    })()
    if (reason) { skipped.push({ node, reason }); continue }
    ready.push({ node, cost: estimateNodeCost(node, provider, inputs.assets.map(asset => (asset.kind === 'video' && !(Number(asset.duration) > 0) && videoSeconds[asset.url] ? { ...asset, duration: videoSeconds[asset.url] } : asset))) })
  }
  return { ready, skipped, total: summarizeCosts(ready.map(item => item.cost)) }
}

// FIX-B2B-20261114: three decimals, so small image prices (e.g. $0.028) never read as $0.00.
export const formatUsd = value => `$${Number(value).toFixed(3)}`
export const formatCostRange = (min, max) => formatUsd(min) === formatUsd(max) ? formatUsd(min) : `${formatUsd(min)}~${formatUsd(max)}`

export function summarizeCosts(costs) {
  const known = costs.filter(cost => cost.known), unknown = costs.length - known.length
  const min = known.reduce((sum, cost) => sum + cost.min, 0), max = known.reduce((sum, cost) => sum + cost.max, 0)
  const range = !known.length ? '' : formatCostRange(min, max)
  const text = !known.length ? '费用待估' : `${range} USD${unknown ? ` + ${unknown} 个节点费用待估` : ''}`
  return { knownCount: known.length, unknownCount: unknown, min, max, text }
}
