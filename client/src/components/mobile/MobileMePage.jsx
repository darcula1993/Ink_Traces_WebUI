import React, { useEffect, useState } from 'react'
import { ChevronRight, Download, FileSearch, KeyRound, Layers3, Library, LogOut, MonitorCog, ReceiptText, Trash2 } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import './mobileMePage.css'

// MOB-M1-SHELL-20261203: 「我的」 page of the phone/tablet shell (scheme A). A grouped list; every row opens
// an existing feature (provider settings, prompt library, PNG Info, cost ledger, layer studio, task trash).
// 「显示与动效」 shows the system preferences the app follows; 「安装到主屏幕」 uses the browser's PWA prompt.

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

export default function MobileMePage({ onAction, notify }) {
  const [displayOpen, setDisplayOpen] = useState(false)
  const [, forceUpdate] = useState(0)
  useEffect(() => {
    const listener = () => forceUpdate(value => value + 1)
    installListeners.add(listener)
    return () => installListeners.delete(listener)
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
    return item.hint
  }

  const reducedMotion = mediaMatches('(prefers-reduced-motion: reduce)')
  const reducedTransparency = mediaMatches('(prefers-reduced-transparency: reduce)')
  const highContrast = mediaMatches('(prefers-contrast: more)')

  return (
    <section className="me-page" data-testid="mobile-me-page" aria-label="我的">
      <div className="me-page-scroll">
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
