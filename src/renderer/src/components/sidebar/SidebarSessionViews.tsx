import React, { Suspense, useMemo, useRef, useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { ActivityThreadCollapseContext } from '@/components/activity/thread-list/activity-thread-collapse-context'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { toggleSetValue } from '../../../../shared/collections/toggle-set-value'

const SidebarAgentsList = lazyWithRetry(() => import('../activity/sidebar/SidebarAgentsList'))
const AiVaultSidebarPanel = lazyWithRetry(
  () => import('../right-sidebar/ai-vault/panel/AiVaultSidebarPanel')
)
const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('../dashboard/sidebar/AgentDashboardSidebarEntry')
)

type SessionView = 'sessions' | 'history'

export function SidebarSessionTabs({
  view,
  onChange
}: {
  view: SessionView
  onChange: (view: SessionView) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="shrink-0 px-2 py-1">
      <SegmentedControl<SessionView>
        ariaLabel={t('auto.components.settings.ManageSessionsSection.a795a9552a', 'Sessions')}
        layout="grid"
        size="xs"
        value={view}
        onValueChange={onChange}
        options={[
          { value: 'sessions', label: t('dashboard.sidebar.projects', 'Projects') },
          { value: 'history', label: t('browser.history.title', 'History') }
        ]}
      />
    </div>
  )
}

export function SidebarSessions({
  view,
  query,
  setQuery,
  onOpenSession
}: {
  view: SessionView
  query: string
  setQuery: (query: string) => void
  onOpenSession: () => void
}): React.JSX.Element {
  const setSidebarBody = useAppStore((s) => s.setSidebarBody)
  const setReadFilter = useAppStore((s) => s.setAgentsReadFilter)
  const setGroupBy = useAppStore((s) => s.setAgentsGroupBy)
  return (
    <>
      <SidebarSessionTabs view={view} onChange={setSidebarBody} />
      <Suspense fallback={<div className="min-h-0 flex-1" />}>
        {view === 'history' ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <AiVaultSidebarPanel />
          </div>
        ) : (
          <SidebarAgentsList
            projectSessions
            readFilter="all"
            setReadFilter={setReadFilter}
            groupBy="project"
            setGroupBy={setGroupBy}
            query={query}
            setQuery={setQuery}
            onOpenSession={onOpenSession}
          />
        )}
      </Suspense>
    </>
  )
}

export function useSidebarActivityState() {
  const [query, setQuery] = useState('')
  const scrollTopRef = useRef(0)
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<ReadonlySet<string>>(() => new Set())
  const collapseState = useMemo(
    () => ({
      collapsedGroupKeys,
      onToggleGroupCollapse: (key: string) =>
        setCollapsedGroupKeys((prev) => toggleSetValue(prev, key))
    }),
    [collapsedGroupKeys]
  )
  return { query, setQuery, scrollTopRef, collapseState }
}

export function SidebarActivity({
  query,
  setQuery,
  scrollTopRef,
  collapseState,
  active,
  showDashboard,
  optionsTarget,
  badgeTarget
}: {
  active: boolean
  showDashboard: boolean
  optionsTarget: HTMLElement | null
  badgeTarget: HTMLElement | null
} & ReturnType<typeof useSidebarActivityState>): React.JSX.Element {
  const readFilter = useAppStore((s) => s.agentsReadFilter)
  const setReadFilter = useAppStore((s) => s.setAgentsReadFilter)
  const groupBy = useAppStore((s) => s.agentsGroupBy)
  const setGroupBy = useAppStore((s) => s.setAgentsGroupBy)
  return (
    <>
      {active && showDashboard ? (
        <Suspense fallback={null}>
          <div className="shrink-0 px-2">
            <AgentDashboardSidebarEntry />
          </div>
        </Suspense>
      ) : null}
      <Suspense fallback={active ? <div className="min-h-0 flex-1" /> : null}>
        <ActivityThreadCollapseContext.Provider value={collapseState}>
          <SidebarAgentsList
            active={active}
            readFilter={readFilter}
            setReadFilter={setReadFilter}
            groupBy={groupBy}
            setGroupBy={setGroupBy}
            query={query}
            setQuery={setQuery}
            optionsTarget={optionsTarget}
            badgeTarget={badgeTarget}
            scrollTopRef={scrollTopRef}
          />
        </ActivityThreadCollapseContext.Provider>
      </Suspense>
    </>
  )
}
