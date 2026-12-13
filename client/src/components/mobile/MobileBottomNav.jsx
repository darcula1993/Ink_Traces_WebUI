import React from 'react'
import { Grid3X3, Images, ListTodo, PanelLeftClose, PanelLeftOpen, Sparkles, UserRound } from 'lucide-react'
import { SHELL_TABS, shellTabForMode } from './mobileShellTabs.js'

const NAV_ICONS = {
  create: Sparkles,
  canvas: Grid3X3,
  library: Images,
  tasks: ListTodo,
  me: UserRound,
}

// MOB-M1-SHELL-20261203 + MOBILE-APP-V3: the shell navigation (scheme A).
// variant="bar" is the phone bottom tab bar; variant="rail" is the tablet left rail (80px; expandable on wide touch).
export default function MobileBottomNav({
  appMode,
  onSelect,
  variant = 'bar',
  expanded = false,
  canExpand = false,
  onToggleExpanded,
  activeTaskCount = 0,
}) {
  const current = shellTabForMode(appMode)
  const rail = variant === 'rail'
  const hasActiveTasks = Number(activeTaskCount) > 0
  return (
    <nav
      className={rail ? `shell-rail ${expanded ? 'is-expanded' : ''}` : 'mobile-bottom-nav'}
      aria-label="主导航"
      data-testid={rail ? 'shell-rail' : 'mobile-bottom-nav'}
      data-expanded={rail ? String(Boolean(expanded)) : undefined}
      data-mobile-tabbar={rail ? undefined : ''}
    >
      {rail && canExpand && (
        <button
          type="button"
          className="shell-rail-toggle"
          data-testid="shell-rail-toggle"
          aria-label={expanded ? '收起侧栏' : '展开侧栏'}
          title={expanded ? '收起侧栏' : '展开侧栏'}
          aria-expanded={expanded}
          onClick={() => onToggleExpanded?.(!expanded)}
        >
          {expanded ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
        </button>
      )}
      {SHELL_TABS.map(item => {
        const Icon = NAV_ICONS[item.value]
        const active = current === item.value
        const showTaskDot = item.value === 'tasks' && hasActiveTasks
        return (
          <button
            key={item.value}
            type="button"
            data-testid={rail ? `shell-rail-${item.value}` : item.testId}
            data-active-tasks={showTaskDot ? String(activeTaskCount) : undefined}
            aria-description={showTaskDot ? `${activeTaskCount} 个任务进行中` : undefined}
            aria-current={active ? 'page' : undefined}
            title={rail && !expanded ? item.label : undefined}
            className={`${rail ? 'shell-rail-item' : 'mobile-bottom-nav-item'} ${active ? 'is-active' : ''}`}
            onClick={() => onSelect?.(item.value)}
          >
            <span className={rail ? 'shell-rail-icon' : 'mobile-bottom-nav-icon'} aria-hidden="true">
              {Icon && <Icon size={22} strokeWidth={active ? 2.1 : 1.75} />}
              {showTaskDot && (
                <span className="mobile-nav-badge-dot" data-testid="nav-active-tasks-dot" aria-hidden="true" data-count={activeTaskCount > 99 ? '99+' : activeTaskCount} />
              )}
            </span>
            <span className={rail ? 'shell-rail-label' : 'mobile-bottom-nav-label'}>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
