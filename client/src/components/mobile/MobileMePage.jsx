import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { ChevronRight, Download, FileSearch, KeyRound, Layers3, Library, LogOut, MonitorCog, ReceiptText, Trash2 } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import BrandMark from '../ui/BrandMark'
import './mobileMePage.css'

// MOB-M1-SHELL-20261203 + MOBILE-APP-V3: 「我的」 page of the phone/tablet shell (scheme A).
// Top Ink Traces workspace overview card (live enabled providers / trash task count / layer studio shortcut)
// followed by grouped utility rows. On phones each tool has one destination on the page.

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

const SECTION_NAMES = ['创作工具', '应用与数据', '账户']

export const ME_PAGE_GROUPS = Object.freeze([
  [
    { id: 'providers', label: '接口管理', hint: '模型与密钥', icon: KeyRound },
    { id: 'prompts', label: '提示词库', hint: '管理常用提示词', icon: Library },
    { id: 'pngInfo', label: 'PNG Info', hint: '读取图片参数', icon: FileSearch },
    { id: 'ledger', label: '用量与费用', hint: '查看费用估算', icon: ReceiptText },
    { id: 'layer', label: '图层工作台', hint: '分解与导出', icon: Layers3 },
  ],
  [
    { id: 'trash', label: '回收站', hint: '恢复已移入的任务', icon: Trash2 },
    { id: 'display', label: '显示与动效', hint: '跟随系统', icon: MonitorCog },
    { id: 'install', label: '安装到主屏幕', hint: '安装方法', icon: Download },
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

const OVERVIEW_ACTIONS = [
  { id: 'providers', label: '接口管理', tabletLabel: '已启用接口', describe: n => `已启用 ${n} 个接口` },
  { id: 'trash', label: '回收站', tabletLabel: '回收站任务', describe: n => `${n} 项任务` },
  { id: 'layer', label: '图层工作台' },
]
const PHONE_GROUPS = ME_PAGE_GROUPS.map(group =>
  group.filter(item => !OVERVIEW_ACTIONS.some(action => action.id === item.id))
)

export default function MobileMePage({ onAction, notify, phone = false }) {
  const [displayOpen, setDisplayOpen] = useState(false)
  const [summary, setSummary] = useState({ providers: null, trash: null })
  const [, forceUpdate] = useState(0)

  useEffect(() => {
    const listener = () => forceUpdate(value => value + 1)
    const preferences = ['prefers-reduced-motion: reduce', 'prefers-reduced-transparency: reduce', 'prefers-contrast: more']
      .map(query => window.matchMedia?.(`(${query})`))
    preferences.forEach(media => media?.addEventListener?.('change', listener))
    installListeners.add(listener)
    return () => {
      installListeners.delete(listener)
      preferences.forEach(media => media?.removeEventListener?.('change', listener))
    }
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
    if (phone && ['prompts', 'ledger'].includes(item.id)) return ''
    if (item.id === 'install') return installed ? '已安装' : deferredInstallPrompt ? '可安装' : item.hint
    return item.hint
  }

  const reducedMotion = mediaMatches('(prefers-reduced-motion: reduce)')
  const reducedTransparency = mediaMatches('(prefers-reduced-transparency: reduce)')
  const highContrast = mediaMatches('(prefers-contrast: more)')

  return (
    <section className="me-page" data-testid="mobile-me-page" aria-label="我的">
      <div className="me-page-scroll">
        <div className="me-overview-card" role="group" data-testid="me-overview-card" aria-label="工作台概览">
          <div className="me-overview-brand">
            <span className="me-overview-mark" aria-hidden="true">
              <BrandMark size={30} variant="hero" />
            </span>
            <div className="me-overview-title-group">
              <strong className="me-overview-title">Ink Traces</strong>
              <span className="me-overview-sub">{phone ? '个人工作台' : '图片、视频与音频创作工作台'}</span>
            </div>
            {phone && (
              <svg className="me-overview-trace" viewBox="0 0 155 64" fill="none" aria-hidden="true">
                {Array.from({ length: 12 }, (_, index) => (
                  <path key={index} stroke="currentColor" strokeWidth=".8" opacity={.5 - index * .035}
                    d={`M0 ${48 - index * 2}Q36 ${32 + index * 4} 74 32T155 ${14 + index * 3}`} />
                ))}
              </svg>
            )}
          </div>
          <div className="me-overview-grid">
            {OVERVIEW_ACTIONS.map(({ id, label, tabletLabel, describe }) => {
              const value = summary[id] ?? '—'
              return (
                <button
                  type="button"
                  key={id}
                  className={`me-overview-stat${describe ? '' : ' is-action'}`}
                  data-testid={phone ? `me-item-${id}` : `me-overview-${id}`}
                  aria-label={describe ? `${label}，${describe(value)}` : label}
                  onClick={() => run(id)}
                >
                  <strong className="me-overview-value" data-testid={phone ? `me-overview-${id}` : undefined}>
                    {describe ? value : <Layers3 size={20} aria-hidden="true" />}
                  </strong>
                  <span className="me-overview-label">
                    {phone ? label : (tabletLabel || label)}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {(phone ? PHONE_GROUPS : ME_PAGE_GROUPS).map((group, index) => (
          <section className="me-section" key={SECTION_NAMES[index]}>
            <h2 className={group[0].danger ? 'sr-only' : 'me-section-title'}>{SECTION_NAMES[index]}</h2>
            <ul className="me-group" aria-label={SECTION_NAMES[index]}>
              {group.map(item => {
                const Icon = item.icon
                const hint = hintFor(item)
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-testid={`me-item-${item.id}`}
                      className={`me-row ${item.danger ? 'is-danger' : ''}`}
                      onClick={() => run(item.id)}
                    >
                      <span className="me-row-icon" aria-hidden="true"><Icon size={19} /></span>
                      <span className="me-row-label">{item.label}</span>
                      {hint && <span className="me-row-hint">{hint}</span>}
                      {!item.danger && <ChevronRight size={16} className="me-row-chevron" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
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
        <p className="me-display-note">启幕、代码雨和过渡动画跟随系统的「减少动态效果」设置。浮层透明度跟随「降低透明度」设置。可在设备的辅助功能中修改。</p>
      </BottomSheet>
    </section>
  )
}
