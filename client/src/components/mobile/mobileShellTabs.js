// MOB-M1-SHELL-20261203 (scheme A, producer decision 12-03): one navigation model for phone and tablet.
// Phone: bottom tab bar; tablet (768-1023, touch 1024): 80px left rail with the same five items.
// The 「创作」 tab covers the three standalone tools (appMode image/video/audio, switched by a segmented
// control in the page header); 「素材」 and 「我的」 are shell-only pages (appMode 'library' / 'me'),
// never shown on the desktop shell.

export const SHELL_TABS = Object.freeze([
  { value: 'create', label: '创作', testId: 'mobile-nav-create' },
  { value: 'canvas', label: '画布', testId: 'mobile-nav-canvas' },
  { value: 'library', label: '素材', testId: 'mobile-nav-library' },
  { value: 'tasks', label: '任务', testId: 'mobile-nav-tasks' },
  { value: 'me', label: '我的', testId: 'mobile-nav-me' },
])

export const CREATION_TYPES = Object.freeze([
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
])

// Modes that only exist in the phone/tablet shell; the desktop shell falls back to the canvas.
export const SHELL_ONLY_MODES = Object.freeze(['library', 'me'])

export const SHELL_PAGE_TITLES = Object.freeze({
  canvas: '画布',
  library: '素材',
  tasks: '任务',
  me: '我的',
  layer: '图层工作台',
})

export function isCreationMode(mode) {
  return mode === 'image' || mode === 'video' || mode === 'audio'
}

export function isShellOnlyMode(mode) {
  return SHELL_ONLY_MODES.includes(mode)
}

// Which tab is highlighted for an appMode. The layer studio is reached from 「我的」 (or a result's
// 「分解图层」) and is a pushed page under 「我的」.
export function shellTabForMode(mode) {
  if (isCreationMode(mode)) return 'create'
  if (mode === 'layer') return 'me'
  if (SHELL_TABS.some(tab => tab.value === mode)) return mode
  return 'create'
}

// appMode a tab opens. 「创作」 returns to the last creation type used in this tab (image by default).
export function modeForShellTab(tab, lastCreationMode = 'image') {
  if (tab === 'create') return isCreationMode(lastCreationMode) ? lastCreationMode : 'image'
  return SHELL_TABS.some(item => item.value === tab) ? tab : 'image'
}

// Pushed (third-level) pages hide the phone tab bar (HIG modal exception): the layer studio.
export function hidesShellTabBar(mode) {
  return mode === 'layer'
}

export function shellPageTitle(mode) {
  return SHELL_PAGE_TITLES[mode] || 'Ink Traces'
}

// Expanded (labelled) tablet rail is only offered on wide touch layouts (landscape >= 1024).
export function canExpandShellRail(width) {
  return Number(width) >= 1024
}
