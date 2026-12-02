import React from 'react'
import { AudioLines, Film, Grid3X3, Image as ImageIcon, ListTodo } from 'lucide-react'
import { MOBILE_NAV_ITEMS } from './mobileShellHelpers.js'

const NAV_ICONS = {
  canvas: Grid3X3,
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
  tasks: ListTodo,
}

export default function MobileBottomNav({ appMode, onSelect }) {
  return (
    <nav
      className="mobile-bottom-nav"
      aria-label="主导航"
      data-testid="mobile-bottom-nav"
    >
      {MOBILE_NAV_ITEMS.map(item => {
        const Icon = NAV_ICONS[item.value]
        const active = appMode === item.value
        return (
          <button
            key={item.value}
            type="button"
            data-testid={item.testId}
            aria-current={active ? 'page' : undefined}
            className={`mobile-bottom-nav-item ${active ? 'is-active' : ''}`}
            onClick={() => onSelect?.(item.value)}
          >
            <span className="mobile-bottom-nav-icon" aria-hidden="true">
              {Icon && <Icon size={20} strokeWidth={active ? 2.1 : 1.75} />}
            </span>
            <span className="mobile-bottom-nav-label">{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
