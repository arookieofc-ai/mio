import { useCallback, useDeferredValue, useMemo, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import {
  includeRetainedProjectSessions,
  includeUnreportedSessionTabs
} from '@/components/sidebar/project-sessions/project-session-tabs'
import { useRetainedProjectSessions } from '@/components/sidebar/project-sessions/retained-project-sessions-registry'
import { includeProjectChatHistory } from '@/components/sidebar/project-sessions/project-chat-history-threads'
import { useProjectChatHistory } from '@/components/sidebar/project-sessions/use-project-chat-history'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { isRunningActivityState } from '../events/activity-event-state'
import {
  useAgentPaneThreadsDefaultHostId,
  type AgentPaneThreadsStoreData
} from './use-agent-pane-thread-store-data'
import {
  getActivityThreadInputs,
  readActivityThreadSnapshot,
  subscribeActivityThreads,
  type ActivityThreadSnapshot
} from './activity-thread-projection'
import { createThreadInputReader } from './activity-thread-input-reader'
import { useActivityThreadChildLineage } from './use-activity-thread-child-lineage'
import {
  EMPTY_PAIRED_DEVICE_IDS_BY_ENVIRONMENT,
  getPairedDeviceIdsByEnvironment
} from '../../../../../shared/workspace-view/workspace-creator-visibility'
import {
  filterThreadsByActivityScope,
  resolveActivityScopeRepoIds
} from '../thread-list/activity-scope-filter'
import {
  createActivityThreadSearchMatcher,
  buildActivityThreadGroups,
  isActivitySearchQueryTooLarge
} from '../thread-list/activity-thread-grouping'
import type {
  ActivityGroupBy,
  ThreadReadFilter
} from '../../../../../shared/agent-status/presentation/agents-view-thread-filters'
import type { ActivityThreadGroup, AgentPaneThread } from './activity-thread-types'

const EMPTY_THREADS: AgentPaneThread[] = []
const EMPTY_GROUPS: ActivityThreadGroup[] = []

/** Every Activity thread before any view filter, read from the window's shared projection. */
export function useAllAgentPaneThreads({
  badgeOnly = false,
  projectSessions = false
}: { badgeOnly?: boolean; projectSessions?: boolean } = {}): ActivityThreadSnapshot {
  const mode = badgeOnly ? 'live' : 'all'
  const subscribe = useCallback(
    (listener: () => void) => subscribeActivityThreads(mode, listener),
    [mode]
  )
  const getRevision = useMemo(
    () => createThreadInputReader(mode, projectSessions),
    [mode, projectSessions]
  )
  const revision = useSyncExternalStore(subscribe, getRevision)
  return readActivityThreadSnapshot(
    mode,
    projectSessions ? getActivityThreadInputs(mode) : revision
  )
}

/** Shared Activity/sidebar pipeline: store data to events, threads, filters and groups. */
export function useAgentPaneThreads(args: {
  query: string
  readFilter: ThreadReadFilter
  groupBy: ActivityGroupBy
  selectedPaneKey: string | null
  showChildAgents?: boolean
  projectSessions?: boolean
  /** Prepare only live badge rows, omitting list groups and bulk-action sets. */
  badgeOnly?: boolean
}): {
  storeData: AgentPaneThreadsStoreData
  allThreads: AgentPaneThread[]
  selectedPaneKeyIsLive: boolean
  effectiveSelectedPaneKey: string | null
  /** Every active view filter applies here; destructive Clear completed must not touch hidden rows. */
  visibleThreads: AgentPaneThread[]
  /** Badge-coherent threads after child classification; ignore transient search/scope/read filters so Mark all read can clear the badge. */
  markAllReadThreads: AgentPaneThread[]
  visibleThreadGroups: ActivityThreadGroup[]
  parentPaneKeyByChild: ReadonlyMap<string, string>
  childAgentPaneKeys: ReadonlySet<string>
} {
  const {
    query,
    readFilter,
    groupBy,
    selectedPaneKey,
    showChildAgents = false,
    projectSessions = false,
    badgeOnly = false
  } = args
  const agentsVisibleHostIds = useAppStore((s) => s.agentsVisibleHostIds)
  const agentsFilterRepoIds = useAppStore((s) => s.agentsFilterRepoIds)
  const hideWorkspacesFromOtherDevices = useAppStore((s) => s.agentsHideWorkspacesFromOtherDevices)
  const hideAutomationGeneratedWorkspaces = useAppStore(
    (s) => s.agentsHideAutomationGeneratedWorkspaces
  )
  const hideCliCreatedWorkspaces = useAppStore((s) => s.agentsHideCliCreatedWorkspaces)
  // Why gated selectors: runtime status churns, and only the other-device filter reads it.
  const runtimeEnvironments = useAppStore((s) =>
    s.agentsHideWorkspacesFromOtherDevices ? s.runtimeEnvironments : null
  )
  const pairedHostStatuses = useAppStoreWithHostStatuses((s, statuses) =>
    s.agentsHideWorkspacesFromOtherDevices ? statuses : null
  )
  const pairedDeviceIdsByEnvironment = useMemo(
    () =>
      runtimeEnvironments && pairedHostStatuses
        ? getPairedDeviceIdsByEnvironment(runtimeEnvironments, pairedHostStatuses)
        : EMPTY_PAIRED_DEVICE_IDS_BY_ENVIRONMENT,
    [runtimeEnvironments, pairedHostStatuses]
  )
  const retainedProjectSessions = useRetainedProjectSessions()
  const {
    storeData: unscopedStoreData,
    allThreads: activityThreads,
    chatNames
  } = useAllAgentPaneThreads({ badgeOnly, projectSessions })
  const savedProjectChats = useProjectChatHistory(
    projectSessions && !badgeOnly,
    unscopedStoreData.structuredTabs
  )
  const allThreads = useMemo(
    () =>
      projectSessions
        ? includeProjectChatHistory(
            unscopedStoreData,
            includeRetainedProjectSessions(
              unscopedStoreData,
              includeUnreportedSessionTabs(unscopedStoreData, activityThreads, chatNames),
              retainedProjectSessions
            ),
            savedProjectChats
          )
        : activityThreads,
    [
      projectSessions,
      unscopedStoreData,
      activityThreads,
      chatNames,
      retainedProjectSessions,
      savedProjectChats
    ]
  )
  const defaultHostId = useAgentPaneThreadsDefaultHostId()
  const storeData = useMemo(
    () => ({ ...unscopedStoreData, defaultHostId }),
    [unscopedStoreData, defaultHostId]
  )

  const selectedPaneKeyIsLive =
    selectedPaneKey === null || allThreads.some((thread) => thread.paneKey === selectedPaneKey)
  const effectiveSelectedPaneKey = selectedPaneKeyIsLive ? selectedPaneKey : null

  // Why scope runs before the per-view filters: host/project/origin scope must stay separate
  // from unread/search narrowing.
  const scopeVisibleThreads = useMemo(() => {
    if (projectSessions) {
      return allThreads
    }
    return filterThreadsByActivityScope({
      threads: allThreads,
      scope: {
        visibleHostIds: agentsVisibleHostIds,
        filterRepoIds: resolveActivityScopeRepoIds(agentsFilterRepoIds, storeData.repoMap),
        defaultHostId: storeData.defaultHostId,
        hideWorkspacesFromOtherDevices,
        pairedDeviceIdsByEnvironment,
        hideAutomationGeneratedWorkspaces,
        hideCliCreatedWorkspaces
      },
      exemptPaneKey: effectiveSelectedPaneKey
    }).threads
  }, [
    projectSessions,
    allThreads,
    agentsVisibleHostIds,
    agentsFilterRepoIds,
    storeData.repoMap,
    storeData.defaultHostId,
    hideWorkspacesFromOtherDevices,
    pairedDeviceIdsByEnvironment,
    hideAutomationGeneratedWorkspaces,
    hideCliCreatedWorkspaces,
    effectiveSelectedPaneKey
  ])

  const { parentPaneKeyByChild, childAgentPaneKeys, hiddenChildAgentPaneKeys } =
    useActivityThreadChildLineage({
      allThreads,
      runtimeAgentOrchestrationByPaneKey: storeData.runtimeAgentOrchestrationByPaneKey,
      savedProjectChats,
      retainedProjectSessions,
      defaultHostId,
      projectSessions,
      showChildAgents,
      badgeOnly
    })

  // Defer list filtering while typed input updates at full priority.
  const deferredQuery = useDeferredValue(query)
  const visibleThreads = useMemo(() => {
    const normalizedQuery = isActivitySearchQueryTooLarge(deferredQuery)
      ? null
      : deferredQuery.trim().toLowerCase()
    const matchesSearchQuery =
      normalizedQuery === null ? null : createActivityThreadSearchMatcher(normalizedQuery)
    return scopeVisibleThreads.filter((thread) => {
      // Keep live agents and the selected row visible after marking read; migration blocks are unavailable.
      if (
        readFilter === 'unread' &&
        !thread.unread &&
        (!isRunningActivityState(thread.currentAgentState) ||
          thread.migrationUnsupportedPtyId !== undefined) &&
        thread.paneKey !== effectiveSelectedPaneKey
      ) {
        return false
      }
      // Why: child agents (e.g. dispatched orchestration workers) are hidden by default to keep top-level agent views and notifications focused on root tasks.
      if (
        !showChildAgents &&
        hiddenChildAgentPaneKeys.has(thread.paneKey) &&
        thread.paneKey !== effectiveSelectedPaneKey
      ) {
        return false
      }
      return matchesSearchQuery !== null && matchesSearchQuery(thread)
    })
  }, [
    scopeVisibleThreads,
    readFilter,
    deferredQuery,
    effectiveSelectedPaneKey,
    showChildAgents,
    hiddenChildAgentPaneKeys
  ])

  const markAllReadThreads = useMemo(
    () =>
      badgeOnly
        ? EMPTY_THREADS
        : allThreads.filter(
            (thread) =>
              showChildAgents ||
              !hiddenChildAgentPaneKeys.has(thread.paneKey) ||
              thread.paneKey === effectiveSelectedPaneKey
          ),
    [allThreads, showChildAgents, hiddenChildAgentPaneKeys, effectiveSelectedPaneKey, badgeOnly]
  )

  const visibleThreadGroups = useMemo(
    () =>
      badgeOnly || projectSessions
        ? EMPTY_GROUPS
        : buildActivityThreadGroups(visibleThreads, groupBy),
    [visibleThreads, groupBy, badgeOnly, projectSessions]
  )

  return {
    storeData,
    allThreads,
    selectedPaneKeyIsLive,
    effectiveSelectedPaneKey,
    visibleThreads,
    markAllReadThreads,
    visibleThreadGroups,
    parentPaneKeyByChild,
    childAgentPaneKeys
  }
}
