import React from 'react'
import { ChevronRight, FileSearch, Layers3, Library, LogOut, Settings } from 'lucide-react'
import BottomSheet from '../ui/BottomSheet'
import { getMobileMoreMenuItems } from './mobileShellHelpers.js'

const MENU_ICONS = {
  layer: Layers3,
  providers: Settings,
  pngInfo: FileSearch,
  prompts: Library,
  logout: LogOut,
}

export default function MobileHeaderMenu({
  open,
  onClose,
  appMode,
  onSelectLayer,
  onOpenProviders,
  onOpenPngInfo,
  onOpenPrompts,
  onLogout,
}) {
  const items = getMobileMoreMenuItems(appMode)
  const handlers = {
    layer: onSelectLayer,
    providers: onOpenProviders,
    pngInfo: onOpenPngInfo,
    prompts: onOpenPrompts,
    logout: onLogout,
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="更多功能"
      subtitle="工具与系统设置"
      height="auto"
      testId="mobile-header-menu-sheet"
      bodyClassName="mobile-menu-sheet-body"
    >
      <div className="mobile-menu-list" role="menu" aria-label="更多功能菜单">
        {items.map(item => {
          const Icon = MENU_ICONS[item.id]
          const isLogout = item.id === 'logout'
          return (
            <React.Fragment key={item.id}>
              {isLogout && <div className="mobile-menu-divider" role="separator" />}
              <button
                type="button"
                role="menuitem"
                data-testid={item.testId}
                className={`mobile-menu-item ${item.active ? 'is-active' : ''} ${item.danger ? 'is-danger' : ''}`}
                onClick={() => {
                  onClose?.()
                  handlers[item.id]?.()
                }}
              >
                <span className="mobile-menu-item-icon" aria-hidden="true">
                  {Icon && <Icon size={18} />}
                </span>
                <span className="mobile-menu-item-text">
                  <span className="mobile-menu-item-label">{item.label}</span>
                  {item.hint && <span className="mobile-menu-item-hint">{item.hint}</span>}
                </span>
                {item.active ? (
                  <span className="mobile-menu-badge">当前</span>
                ) : !item.danger ? (
                  <ChevronRight size={16} className="mobile-menu-chevron" aria-hidden="true" />
                ) : null}
              </button>
            </React.Fragment>
          )
        })}
      </div>
    </BottomSheet>
  )
}
