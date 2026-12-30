import React, { useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { THREADS_SECTION_GROUP_KEY } from '../../../../../shared/sidebar-list/sections/group-keys'
import type {
  ActivityGroupBy,
  ThreadReadFilter
} from '../../../../../shared/agent-status/presentation/agents-view-thread-filters'
import { SidebarSectionHeader } from '../SidebarSectionHeader'

const SidebarAgentsList = lazyWithRetry(
  () => import('@/components/activity/sidebar/SidebarAgentsList')
)

/** Cross-project agent threads, grouped and opened through the project-sessions list. */
export function SidebarThreads({
  onOpen,
  visible,
  standalone
}: {
  onOpen: () => void
  visible: boolean
  standalone: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const collapsed = useAppStore(
    (s) => !standalone && s.collapsedGroups.has(THREADS_SECTION_GROUP_KEY)
  )
  const toggleCollapsedGroup = useAppStore((s) => s.toggleCollapsedGroup)
  const [query, setQuery] = useState('')
  const [readFilter, setReadFilter] = useState<ThreadReadFilter>('all')
  const [groupBy, setGroupBy] = useState<ActivityGroupBy>('project')
  if (!visible) {
    return null
  }
  const collapseLabel = collapsed
    ? t('threads.expand', 'Expand threads')
    : t('threads.collapse', 'Collapse threads')
  return (
    <div
      className={cn(
        // min-h-12 keeps the Threads header visible in a short sidebar, like Bots.
        'flex min-h-12 flex-col pb-2',
        standalone ? 'flex-1' : 'max-h-[40%] border-t border-worktree-sidebar-section-divider',
        '[[data-sidebar-content-viewport]>&]:-mr-1 [[data-sidebar-content-viewport]>&]:pr-1'
      )}
    >
      <SidebarSectionHeader
        customizeSection="threads"
        title={t('threads.title', 'Threads')}
        sectionId="threads"
        fold={
          standalone
            ? undefined
            : {
                collapsed,
                label: collapseLabel,
                onToggle: () => toggleCollapsedGroup(THREADS_SECTION_GROUP_KEY)
              }
        }
        actions={null}
      />
      {collapsed ? null : (
        <React.Suspense fallback={null}>
          <SidebarAgentsList
            projectSessions
            readFilter={readFilter}
            setReadFilter={setReadFilter}
            groupBy={groupBy}
            setGroupBy={setGroupBy}
            query={query}
            setQuery={setQuery}
            onOpenSession={onOpen}
          />
        </React.Suspense>
      )}
    </div>
  )
}
