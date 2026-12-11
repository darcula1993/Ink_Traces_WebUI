import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { ChevronRight, Download, FileSearch, KeyRound, Layers3, Library, LogOut, MonitorCog, ReceiptText, Trash2 } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import BrandMark from '../ui/BrandMark'
import './mobileMePage.css'

// MOB-M1-SHELL-20261203 + MOBILE-APP-V3: 「我的」 page of the phone/tablet shell (scheme A).
// Top Ink Traces workspace overview card (live enabled providers / trash task count / layer studio shortcut)
// followed by the three grouped lists; every row opens an existing feature (>=48px touch height).

// The install prompt can fire before this page is ever shown: capture it once at module load.
let deferredInstallPrompt = null
const installListeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    deferredInstallPrompt = event
    installListeners.forEach(listener => listener())
  })
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null
    installListeners.forEach(listener => listener())
  })
}

function mediaMatches(query) {
  try { return Boolean(window.matchMedia?.(query)?.matches) } catch { return false }
}

export function isStandaloneDisplay() {
  return mediaMatches('(display-mode: standalone)') || Boolean(globalThis.navigator?.standalone)
}

export const ME_PAGE_GROUPS = Object.freeze([
  [
    { id: 'providers', label: '接口管理', hint: '模型端点与密钥配置', icon: KeyRound },
    { id: 'prompts', label: '提示词库', hint: '浏览、编辑或填入提示词', icon: Library },
    { id: 'pngInfo', label: 'PNG Info', hint: '读取图片元数据并复用参数', icon: FileSearch },
    { id: 'ledger', label: '用量与费用', hint: '估算费用账本', icon: ReceiptText },
  ],
  [
    { id: 'layer', label: '图层工作台', hint: '上传图片或从结果分解', icon: Layers3 },
    { id: 'trash', label: '回收站', hint: '已移入回收站的任务', icon: Trash2 },
    { id: 'display', label: '显示与动效', hint: '跟随系统设置', icon: MonitorCog },
    { id: 'install', label: '安装到主屏幕', hint: 'PWA', icon: Download },
  ],
  [
    { id: 'logout', label: '退出登录', hint: '', icon: LogOut, danger: true },
  ],
])

function countAvailableProviders(responses) {
  const names = new Set()
  const [imgRes, vidRes, audRes, profRes] = responses
  for (const res of [imgRes, vidRes, audRes]) {
    if (res?.status !== 'fulfilled') continue
    const map = res.value?.data?.providers || {}
    for (const [key, info] of Object.entries(map)) {
      if (info?.available) names.add(key)
    }
  }
  if (profRes?.status === 'fulfilled') {
    const profiles = profRes.value?.data?.profiles || []
    for (const profile of profiles) {
      if (profile?.enabled !== false && profile?.id) names.add(`profile:${profile.id}`)
    }
  }
  return names.size
}

export default function MobileMePage({ onAction, notify }) {
  const [displayOpen, setDisplayOpen] = useState(false)
  const [summary, setSummary] = useState({ providers: null, trash: null })
  const [, forceUpdate] = useState(0)

  useEffect(() => {
    const listener = () => forceUpdate(value => value + 1)
    installListeners.add(listener)
    return () => installListeners.delete(listener)
  }, [])

  // Read-only workspace overview stats: enabled providers + trashed tasks (fails softly).
  useEffect(() => {
    let alive = true
    const controller = new AbortController()
    Promise.allSettled([
      axios.get('/api/provider', { signal: controller.signal }),
      axios.get('/api/video/provider', { signal: controller.signal }),
      axios.get('/api/audio/provider', { signal: controller.signal }),
      axios.get('/api/provider-profiles', { signal: controller.signal }),
      axios.get('/api/tasks', { params: { deleted: true, limit: 1, offset: 0 }, signal: controller.signal }),
    ]).then(results => {
      if (!alive) return
      const providerResponded = results.slice(0, 4).some(r => r.status === 'fulfilled')
      const providers = providerResponded ? countAvailableProviders(results.slice(0, 4)) : null
      const trashResult = results[4]
      const trash = trashResult?.status === 'fulfilled' && Number.isFinite(Number(trashResult.value?.data?.total))
        ? Number(trashResult.value.data.total)
        : null
      setSummary({ providers, trash })
    })
    return () => {
      alive = false
      controller.abort()
    }
  }, [])

  const installed = isStandaloneDisplay()
  const install = async () => {
    if (installed) { notify?.('已在主屏幕应用中运行'); return }
    const prompt = deferredInstallPrompt
    if (!prompt) {
      notify?.('请在浏览器菜单中选择「添加到主屏幕」或「安装应用」', 'info')
      return
    }
    deferredInstallPrompt = null
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice?.outcome === 'accepted') notify?.('已添加到主屏幕')
    } catch {
      notify?.('浏览器未能打开安装提示，请从浏览器菜单安装', 'error')
    }
    forceUpdate(value => value + 1)
  }

  const run = id => {
    if (id === 'display') { setDisplayOpen(true); return }
    if (id === 'install') { install(); return }
    onAction?.(id)
  }

  const hintFor = item => {
    if (item.id === 'install') return installed ? '已安装' : deferredInstallPrompt ? '可安装' : 'PWA'
    if (item.id === 'providers' && summary.providers !== null) return `已启用 ${summary.providers} 个`
    if (item.id === 'trash' && summary.trash !== null && summary.trash > 0) return `${summary.trash} 项`
    return item.hint
  }

  const reducedMotion = mediaMatches('(prefers-reduced-motion: reduce)')
  const reducedTransparency = mediaMatches('(prefers-reduced-transparency: reduce)')
  const highContrast = mediaMatches('(prefers-contrast: more)')

  return (
    <section className="me-page" data-testid="mobile-me-page" aria-label="我的">
      <div className="me-page-scroll">
        <div className="me-overview-card" data-testid="me-overview-card" aria-label="工作台概览">
          <div className="me-overview-brand">
            <span className="me-overview-mark" aria-hidden="true">
              <BrandMark size={22} variant="default" />
            </span>
            <div className="me-overview-title-group">
              <strong className="me-overview-title">Ink Traces</strong>
              <span className="me-overview-sub">AI 视觉与音频创作工作台</span>
            </div>
          </div>
          <div className="me-overview-grid">
            <button
              type="button"
              className="me-overview-stat"
              data-testid="me-overview-providers"
              onClick={() => run('providers')}
            >
              <strong className="me-overview-value">{summary.providers === null ? '—' : summary.providers}</strong>
              <span className="me-overview-label">已启用接口</span>
            </button>
            <button
              type="button"
              className="me-overview-stat"
              data-testid="me-overview-trash"
              onClick={() => run('trash')}
            >
              <strong className="me-overview-value">{summary.trash === null ? '—' : summary.trash}</strong>
              <span className="me-overview-label">回收站任务</span>
            </button>
            <button
              type="button"
              className="me-overview-stat is-action"
              data-testid="me-overview-layer"
              onClick={() => run('layer')}
            >
              <strong className="me-overview-value"><Layers3 size={17} aria-hidden="true" /></strong>
              <span className="me-overview-label">图层工作台</span>
            </button>
          </div>
        </div>

        {ME_PAGE_GROUPS.map((group, index) => (
          <div className="me-group" role="list" key={index}>
            {group.map(item => {
              const Icon = item.icon
              const hint = hintFor(item)
              return (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  data-testid={`me-item-${item.id}`}
                  className={`me-row ${item.danger ? 'is-danger' : ''}`}
                  onClick={() => run(item.id)}
                >
                  <span className="me-row-icon" aria-hidden="true"><Icon size={17} /></span>
                  <span className="me-row-label">{item.label}</span>
                  {hint && <span className="me-row-hint">{hint}</span>}
                  {!item.danger && <ChevronRight size={16} className="me-row-chevron" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <BottomSheet
        open={displayOpen}
        onClose={() => setDisplayOpen(false)}
        title="显示与动效"
        subtitle="跟随系统辅助功能设置"
        height="auto"
        testId="me-display-sheet"
        bodyClassName="me-display-body"
      >
        <dl className="me-display-list">
          <div><dt>减少动态效果</dt><dd data-testid="me-display-motion">{reducedMotion ? '已开启（系统）' : '未开启'}</dd></div>
          <div><dt>降低透明度</dt><dd>{reducedTransparency ? '已开启（系统）' : '未开启'}</dd></div>
          <div><dt>增强对比度</dt><dd>{highContrast ? '已开启（系统）' : '未开启'}</dd></div>
        </dl>
        <p className="me-display-note">开机启幕、代码雨和过渡动画会跟随系统「减少动态效果」；浮层玻璃会跟随「降低透明度」。请在系统的辅助功能设置中修改。</p>
      </BottomSheet>
    </section>
  )
}
