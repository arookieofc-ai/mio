import React, { useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { SidebarActivityBadge } from './sidebar-activity-badge'
import { activityThreadStatusId } from '@/components/activity/threads/activity-thread-presentation'
import { Input } from '@/components/ui/input'
import { buildProjectSessionGroups } from '@/components/sidebar/project-sessions/project-session-groups'
import { sessionTabKey } from '@/components/sidebar/project-sessions/project-session-tabs'
import { ProjectSessionHeader } from '@/components/sidebar/project-sessions/ProjectSessionHeader'
import type { ActivityThreadGroup, AgentPaneThread } from '../threads/activity-thread-types'
import { useAppStore } from '@/store'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { webRuntimeState } from '@/web/runtime/client/web-runtime-session'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { useTranslate } from '@/i18n/use-translate'
import {
  hasActivityThreadWorkspace,
  openInlineSubagent
} from '@/components/activity/thread-list/activity-thread-actions'
import type { AgentChildRowModel } from '../../../../../shared/agent-status/presentation/agent-child-row-model'
import { useActivityThreadActionBindings } from '@/components/activity/thread-list/use-activity-thread-action-bindings'
import { ActivityThreadListPane } from '@/components/activity/thread-list/activity-thread-list-pane'
import { useAgentPaneThreads } from '@/components/activity/threads/use-agent-pane-threads'
import { getFocusedAgentPaneKeyForWorktree } from '@/components/sidebar/workspace-card/activity/focused-agent-row-highlight'
import '@/components/activity/thread-list/activity-thread-controls'
import { ActivityThreadOptionsMenu } from '@/components/activity/thread-list/activity-thread-options-menu'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import type {
  ActivityGroupBy,
  ThreadReadFilter
} from '../../../../../shared/agent-status/presentation/agents-view-thread-filters'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

/** Select threads by revealing their existing panes; threads whose panes are gone remain listed but inert. */
export type SidebarAgentsListProps = {
  active?: boolean
  projectSessions?: boolean
  onOpenSession?: () => void
  readFilter: ThreadReadFilter
  setReadFilter: (filter: ThreadReadFilter) => void
  groupBy: ActivityGroupBy
  setGroupBy: (groupBy: ActivityGroupBy) => void
  query: string
  setQuery: (query: string) => void
  badgeTarget?: HTMLElement | null
  optionsTarget?: HTMLElement | null
  scrollTopRef?: React.MutableRefObject<number>
}

export default function SidebarAgentsList({
  active = true,
  badgeTarget,
  ...listProps
}: SidebarAgentsListProps): React.JSX.Element | null {
  useTranslation()
  const showChildAgents = useAppStore((s) => s.agentsShowChildAgents)
  const selectedPaneKey = useAppStore((s) => {
    if (!active || !s.activeWorktreeId) {
      return null
    }
    const focused = getFocusedAgentPaneKeyForWorktree(s, s.activeWorktreeId)
    if (focused || !listProps.projectSessions) {
      return focused
    }
    const tab = s.getActiveTab(s.activeWorktreeId)
    if (tab?.contentType === 'agent-session') {
      return chatPaneKey(tab.entityId)
    }
    return s.activeTabType === 'terminal' && s.activeTabId ? sessionTabKey(s.activeTabId) : null
  })

  const threads = useAgentPaneThreads({
    query: listProps.query,
    readFilter: listProps.readFilter,
    groupBy: listProps.groupBy,
    selectedPaneKey,
    showChildAgents: listProps.projectSessions ? true : showChildAgents,
    projectSessions: listProps.projectSessions,
    badgeOnly: !active
  })
  const { visibleThreads } = threads

  const counts = { attention: 0, working: 0 }
  for (const thread of visibleThreads) {
    if (!thread.currentAgentState) {
      continue
    }
    const status = activityThreadStatusId(thread)
    if (status === 'waiting' || status === 'blocked') {
      counts.attention += 1
    } else if (status === 'working' || status === 'monitoring') {
      counts.working += 1
    }
  }

  const badge = badgeTarget
    ? createPortal(<SidebarActivityBadge counts={counts} />, badgeTarget)
    : null
  if (!active) {
    return badge
  }

  return (
    <>
      {badge}
      <SidebarAgentsListBody {...listProps} threads={threads} />
    </>
  )
}

function SidebarAgentsListBody({
  readFilter,
  setReadFilter,
  groupBy,
  setGroupBy,
  query,
  setQuery,
  optionsTarget,
  scrollTopRef,
  projectSessions = false,
  onOpenSession,
  threads
}: Omit<SidebarAgentsListProps, 'active' | 'badgeTarget'> & {
  threads: ReturnType<typeof useAgentPaneThreads>
}): React.JSX.Element {
  const t = useTranslate()
  // Subscribe here because the translated search row mounts conditionally.
  useTranslation()
  const compactMode = useAppStore((s) => s.agentsCompactMode)
  const setCompactMode = useAppStore((s) => s.setAgentsCompactMode)
  const showSearch = useAppStore((s) => s.agentsShowSearch)
  const setShowSearch = useAppStore((s) => s.setAgentsShowSearch)
  const showChildAgents = useAppStore((s) => s.agentsShowChildAgents)
  const setShowChildAgents = useAppStore((s) => s.setAgentsShowChildAgents)
  const activityFilterInputRef = useRef<HTMLInputElement | null>(null)

  const handleShowSearchChange = useCallback(
    (visible: boolean) => {
      setShowSearch(visible)
      if (!visible) {
        setQuery('')
        return
      }
      // Focus after the newly visible input mounts.
      requestAnimationFrame(() => activityFilterInputRef.current?.focus())
    },
    [setQuery, setShowSearch]
  )

  const {
    storeData,
    effectiveSelectedPaneKey,
    visibleThreads,
    markAllReadThreads,
    visibleThreadGroups
  } = threads

  const {
    markThreadRead,
    markThreadUnread,
    markThreadsRead,
    markThreadsUnread,
    selectThread,
    jumpToWorkspace,
    markAllThreadsRead,
    hasUnreadThreads,
    hasCompletedThreads,
    handleClearCompleted
  } = useActivityThreadActionBindings({
    visibleThreads,
    markAllReadThreads,
    acknowledgeAgents: storeData.acknowledgeAgents,
    unacknowledgeAgents: storeData.unacknowledgeAgents
  })

  const bots = useBots(projectSessions)
  const botGroups = useBotGroups(projectSessions)
  const proxyEnvironmentId = isPairedWebClientWindow()
    ? webRuntimeState.activeEnvironment?.id
    : undefined
  const proxyRuntimeHostId = proxyEnvironmentId
    ? toRuntimeExecutionHostId(proxyEnvironmentId)
    : undefined
  const projectGroups = useMemo(
    () =>
      projectSessions
        ? buildProjectSessionGroups(
            storeData,
            visibleThreads,
            query,
            [...bots, ...botGroups],
            proxyRuntimeHostId,
            threads.parentPaneKeyByChild
          )
        : [],
    [
      projectSessions,
      storeData,
      visibleThreads,
      query,
      bots,
      botGroups,
      proxyRuntimeHostId,
      threads.parentPaneKeyByChild
    ]
  )
  const projectGroupsByKey = useMemo(
    () => new Map(projectGroups.map((group) => [group.key, group])),
    [projectGroups]
  )
  const renderProjectHeader = useCallback(
    (group: ActivityThreadGroup, collapsed: boolean, onToggle: () => void) => {
      const project = projectGroupsByKey.get(group.key)
      return project ? (
        <ProjectSessionHeader
          group={project}
          collapsed={collapsed}
          onToggle={onToggle}
          onOpenSession={onOpenSession}
        />
      ) : null
    },
    [projectGroupsByKey, onOpenSession]
  )
  const openThread = useCallback(
    (thread: AgentPaneThread) => {
      selectThread(thread)
      onOpenSession?.()
    },
    [selectThread, onOpenSession]
  )
  const handleSelectSubagent = useCallback(
    (parentThread: AgentPaneThread, model: AgentChildRowModel) => {
      openInlineSubagent(parentThread, model)
      onOpenSession?.()
    },
    [onOpenSession]
  )

  const worktreesByRepo = selectWorktreesByRepo(storeData)
  const detectedWorktreesByRepo = selectDetectedWorktreesByRepo(storeData)
  const folderWorkspaces = selectFolderWorkspaces(storeData)

  const canJumpToWorkspace = useCallback(
    (thread: Parameters<typeof hasActivityThreadWorkspace>[0]) =>
      hasActivityThreadWorkspace(thread, {
        worktreesByRepo,
        detectedWorktreesByRepo,
        folderWorkspaces,
        floatingWorkspacePath: storeData.floatingWorkspacePath,
        defaultHostId: storeData.defaultHostId
      }),
    [
      worktreesByRepo,
      detectedWorktreesByRepo,
      folderWorkspaces,
      storeData.floatingWorkspacePath,
      storeData.defaultHostId
    ]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showSearch || projectSessions ? (
        <div className="shrink-0 border-b border-border px-2 py-1.5">
          <Input
            ref={activityFilterInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (projectSessions) {
                  setQuery('')
                } else {
                  handleShowSearchChange(false)
                }
              }
            }}
            placeholder={t(
              'auto.components.activity.ActivityPrototypePage.795cbf26e2',
              'Filter...'
            )}
            className="h-7 w-full text-[11px] shadow-none focus-visible:ring-0"
            aria-label={t('auto.components.activity.ActivityPrototypePage.search', 'Search')}
          />
        </div>
      ) : null}
      <ActivityThreadListPane
        activityFilterInputRef={activityFilterInputRef}
        query={query}
        onQueryChange={setQuery}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        readFilter={readFilter}
        onReadFilterChange={setReadFilter}
        compactMode={compactMode}
        showChildAgents={showChildAgents}
        hasUnreadThreads={hasUnreadThreads}
        onCompactModeChange={setCompactMode}
        onShowChildAgentsChange={setShowChildAgents}
        onMarkAllThreadsRead={markAllThreadsRead}
        hasCompletedThreads={hasCompletedThreads}
        onClearCompleted={handleClearCompleted}
        visibleThreadGroups={projectSessions ? projectGroups : visibleThreadGroups}
        visibleThreadCount={
          projectSessions
            ? projectGroups.reduce((count, group) => count + group.threads.length, 0)
            : visibleThreads.length
        }
        renderGroupHeader={projectSessions ? renderProjectHeader : undefined}
        parentPaneKeyByChild={projectSessions ? threads.parentPaneKeyByChild : undefined}
        onSelectSubagent={projectSessions ? handleSelectSubagent : undefined}
        emptyMessage={
          projectSessions
            ? query.trim()
              ? t(
                  'auto.components.new.workspace.ProjectCombobox.empty',
                  'No projects match your search.'
                )
              : t('auto.components.new.workspace.ProjectCombobox.noProjects', 'No projects yet.')
            : undefined
        }
        selectedPaneKey={effectiveSelectedPaneKey}
        onSelectThread={openThread}
        onJumpToWorkspace={jumpToWorkspace}
        onMarkThreadRead={markThreadRead}
        onMarkThreadUnread={markThreadUnread}
        onMarkThreadsRead={markThreadsRead}
        onMarkThreadsUnread={markThreadsUnread}
        canJumpToWorkspace={canJumpToWorkspace}
        allowMarkUnreadWhenSelected
        showJumpAction={false}
        showFilterControls={false}
        showOptionsMenu={false}
        showInlineActions={false}
        scrollTopRef={scrollTopRef}
      />
      {optionsTarget
        ? createPortal(
            <ActivityThreadOptionsMenu
              groupBy={groupBy}
              onGroupByChange={setGroupBy}
              compactMode={compactMode}
              showChildAgents={showChildAgents}
              hasUnreadThreads={hasUnreadThreads}
              hasCompletedThreads={hasCompletedThreads}
              onCompactModeChange={setCompactMode}
              onShowChildAgentsChange={setShowChildAgents}
              onMarkAllThreadsRead={markAllThreadsRead}
              onClearCompleted={handleClearCompleted}
              showSearch={showSearch}
              onShowSearchChange={handleShowSearchChange}
              unreadOnly={readFilter === 'unread'}
              onUnreadOnlyChange={(unreadOnly) => setReadFilter(unreadOnly ? 'unread' : 'all')}
            />,
            optionsTarget
          )
        : null}
    </div>
  )
}
