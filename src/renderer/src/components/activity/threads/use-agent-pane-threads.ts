import { useCallback, useDeferredValue, useMemo, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import {
  includeRetainedProjectSessions,
  includeUnreportedSessionTabs
} from '@/components/sidebar/project-sessions/project-session-tabs'
import { useRetainedProjectSessions } from '@/components/sidebar/project-sessions/retained-project-sessions-registry'
import { includeProjectChatHistory } from '@/components/sidebar/project-sessions/project-chat-history-threads'
import { useProjectChatHistory } from '@/components/sidebar/project-sessions/use-project-chat-history'
import { useProjectSessionParents } from '@/components/sidebar/project-sessions/use-project-session-parents'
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
import { classifyChildAgents } from './activity-thread-child-agent'
import {
  EMPTY_PAIRED_DEVICE_IDS_BY_ENVIRONMENT,
  getPairedDeviceIdsByEnvironment
} from '../../../../../shared/workspace-view/workspace-creator-visibility'
import {
  filterThreadsByActivityScope,
  resolveActivityScopeRepoIds
} from '../thread-list/activity-scope-filter'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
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

const EMPTY_PANE_KEYS: ReadonlySet<string> = new Set()
const EMPTY_PARENT_PANE_KEYS: ReadonlyMap<string, string> = new Map()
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

  // Classify children over all threads so scoped-out parents do not orphan workers; reuse map for project session nesting.
  const childClassification = useMemo(() => {
    if (badgeOnly) {
      return null
    }
    // History rows carry durable dispatch lineage only; live runtime contexts stay authoritative.
    let lineage = storeData.runtimeAgentOrchestrationByPaneKey
    const historyKeys = savedProjectChats.filter((entry) => entry.parentPaneKey)
    if (historyKeys.length > 0) {
      lineage = { ...lineage }
      for (const entry of historyKeys) {
        const paneKey = chatPaneKey(entry.sessionId)
        if (!lineage[paneKey] && entry.parentPaneKey) {
          lineage[paneKey] = {
            taskId: `history:${entry.sessionId}`,
            dispatchId: `history:${entry.sessionId}`,
            parentPaneKey: entry.parentPaneKey
          }
        }
      }
    }
    return classifyChildAgents(allThreads, lineage)
  }, [allThreads, badgeOnly, storeData, savedProjectChats])
  const knownParents = useMemo(() => {
    if (!childClassification) {
      return EMPTY_PARENT_PANE_KEYS
    }
    if (!projectSessions || retainedProjectSessions.length === 0) {
      return childClassification.parentPaneKeyByChild
    }
    const merged = new Map(childClassification.parentPaneKeyByChild)
    const presentKeys = new Set(allThreads.map((thread) => thread.paneKey))
    for (const record of retainedProjectSessions) {
      if (
        record.parentPaneKey &&
        !merged.has(record.paneKey) &&
        presentKeys.has(record.paneKey) &&
        presentKeys.has(record.parentPaneKey)
      ) {
        merged.set(record.paneKey, record.parentPaneKey)
      }
    }
    return merged
  }, [childClassification, projectSessions, retainedProjectSessions, allThreads])
  const parentPaneKeyByChild = useProjectSessionParents(
    allThreads,
    defaultHostId,
    knownParents,
    projectSessions && !badgeOnly
  )
  const hiddenChildAgentPaneKeys =
    badgeOnly || showChildAgents
      ? EMPTY_PANE_KEYS
      : (childClassification?.hidden ?? EMPTY_PANE_KEYS)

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
      // Why: child agents (e.g. dispatched orchestration workers) are hidden by default to keep top-level agent views focused on root tasks; a live child always keeps its own row.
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
    parentPaneKeyByChild
  }
}
