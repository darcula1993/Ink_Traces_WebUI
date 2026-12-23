import React from 'react'
import { AudioLines, Film, Image as ImageIcon, Layers3, LayoutList } from 'lucide-react'
import useSlidingIndicator from '../ui/slidingIndicator.js'

export const GLOBAL_TASK_TYPE_TABS = Object.freeze([
  { value: 'all', label: '全部', icon: LayoutList },
  { value: 'image', label: '图片', icon: ImageIcon },
  { value: 'video', label: '视频', icon: Film },
  { value: 'audio', label: '音频', icon: AudioLines },
  { value: 'layer', label: '图层', icon: Layers3 },
])

// UI-W1-TASKS-20261203: type tabs of the global task center. On desktop they sit at the left of the
// task gallery toolbar (one row with views, search and tools); on phones they are a swipeable chip row.
export default function TaskTypeTabs({ active, onChange, chips = false }) {
  const slide = useSlidingIndicator()
  return (
    <div ref={slide} className={`global-task-type-tabs ${chips ? 'is-chips' : ''}`} role="tablist" aria-label="任务类型">
      {GLOBAL_TASK_TYPE_TABS.map(tab => {
        const Icon = tab.icon
        const selected = active === tab.value
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={`task-type-tab-${tab.value}`}
            onClick={() => onChange?.(tab.value)}
            className={`global-task-type-tab ${selected ? 'is-active' : ''}`}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{tab.label}</span>
          </button>
        )
      })}
    </div>
  )
}
