import React from 'react'
import TaskGallery from './TaskGallery'
import { GLOBAL_TASK_TYPE_TABS } from './gallery/TaskTypeTabs.jsx'
import './gallery/taskMobile.css'

export { GLOBAL_TASK_TYPE_TABS }

// UI-W1-TASKS-20261203: the separate "全局任务中心" heading row is gone. Type tabs live in the task
// gallery toolbar (desktop: one row = type tabs | views | search & tools; phone: swipeable type chips
// above the single-row compact bar shared with the tool result panes).
// MOB-M1-SHELL-20261203: page=true when mounted as the shell 「任务」 tab (phone: one status-chip row, type in a
// 「类型」 chip, row list); initialView opens a view directly (「我的 › 回收站」 → 'trash').
// MOB-M3-TABLET-20261203: on tablets the page is a 列表 340px + 详情 split; onUseAsReference / onDecompose feed
// the docked detail's 作为参考 / 分解图层.
export default function GlobalTaskCenter({
  activeType = 'all',
  activeCount,
  onTypeChange,
  refreshToken,
  onReuseTask,
  initialView = 'all',
  page = false,
  onUseAsReference,
  onDecompose,
}) {
  const safeType = GLOBAL_TASK_TYPE_TABS.some(tab => tab.value === activeType) ? activeType : 'all'
  return (
    <section
      className="global-task-center"
      data-testid="global-task-center"
      data-active-type={safeType}
      data-shell-page={page ? 'true' : undefined}
      aria-label="全局任务中心"
    >
      <div className="global-task-center-body">
        <TaskGallery
          mode={safeType}
          allowTrash
          compactMobile
          showTypeBadge={safeType === 'all'}
          refreshToken={refreshToken}
          onReuseTask={onReuseTask}
          typeTab={safeType}
          onTypeTabChange={onTypeChange}
          initialView={initialView}
          mobilePage={page}
          globalActiveCount={activeCount}
          onUseAsReference={onUseAsReference}
          onDecompose={onDecompose}
        />
      </div>
    </section>
  )
}
