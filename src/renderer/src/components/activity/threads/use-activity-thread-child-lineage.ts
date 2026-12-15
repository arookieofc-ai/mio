import { useMemo } from 'react'
import type { RetainedProjectSession } from '@/components/sidebar/project-sessions/retained-project-sessions-registry'
import { useProjectSessionParents } from '@/components/sidebar/project-sessions/use-project-session-parents'
import type { ProjectChatHistoryEntry } from '../../../../../shared/agent-session/view/project-chat-history'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { AgentStatusOrchestrationContext } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  classifyChildAgents,
  collectChildAgentPaneKeys,
  collectDirectParentPaneKeys
} from './activity-thread-child-agent'
import type { AgentPaneThread } from './activity-thread-types'

const EMPTY_PANE_KEYS: ReadonlySet<string> = new Set()
const EMPTY_PARENT_PANE_KEYS: ReadonlyMap<string, string> = new Map()

/** Resolves parent-child session lineage and hidden child pane keys for Activity and Project Sessions views. */
export function useActivityThreadChildLineage(args: {
  allThreads: readonly AgentPaneThread[]
  runtimeAgentOrchestrationByPaneKey: Readonly<Record<string, AgentStatusOrchestrationContext>>
  savedProjectChats: readonly ProjectChatHistoryEntry[]
  retainedProjectSessions: readonly RetainedProjectSession[]
  defaultHostId: ExecutionHostId
  projectSessions: boolean
  showChildAgents: boolean
  badgeOnly: boolean
}): {
  parentPaneKeyByChild: ReadonlyMap<string, string>
  childAgentPaneKeys: ReadonlySet<string>
  hiddenChildAgentPaneKeys: ReadonlySet<string>
} {
  const {
    allThreads,
    runtimeAgentOrchestrationByPaneKey,
    savedProjectChats,
    retainedProjectSessions,
    defaultHostId,
    projectSessions,
    showChildAgents,
    badgeOnly
  } = args

  // Classify children over all threads so scoped-out parents do not orphan workers; reuse map for project session nesting.
  const childClassification = useMemo(() => {
    if (badgeOnly) {
      return null
    }
    // History rows carry durable dispatch lineage only; live runtime contexts stay authoritative.
    const historyKeys = savedProjectChats.filter((entry) => entry.parentPaneKey)
    let lineage = runtimeAgentOrchestrationByPaneKey
    if (historyKeys.length > 0) {
      const merged: Record<string, AgentStatusOrchestrationContext> = {
        ...runtimeAgentOrchestrationByPaneKey
      }
      for (const entry of historyKeys) {
        const paneKey = chatPaneKey(entry.sessionId)
        if (!merged[paneKey] && entry.parentPaneKey) {
          merged[paneKey] = {
            taskId: `history:${entry.sessionId}`,
            dispatchId: `history:${entry.sessionId}`,
            parentPaneKey: entry.parentPaneKey
          }
        }
      }
      lineage = merged
    }
    return classifyChildAgents(allThreads, lineage)
  }, [allThreads, badgeOnly, runtimeAgentOrchestrationByPaneKey, savedProjectChats])

  const knownParents = useMemo(() => {
    if (projectSessions) {
      if (!childClassification) {
        return EMPTY_PARENT_PANE_KEYS
      }
      if (retainedProjectSessions.length === 0) {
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
    }
    if (allThreads.length === 0) {
      return EMPTY_PARENT_PANE_KEYS
    }
    const merged = new Map(childClassification?.parentPaneKeyByChild)
    for (const [paneKey, parentPaneKey] of collectDirectParentPaneKeys(
      allThreads,
      runtimeAgentOrchestrationByPaneKey
    )) {
      if (!merged.has(paneKey)) {
        merged.set(paneKey, parentPaneKey)
      }
    }
    if (retainedProjectSessions.length > 0) {
      const presentKeys = new Set(allThreads.map((thread) => thread.paneKey))
      for (const record of retainedProjectSessions) {
        if (
          record.parentPaneKey &&
          record.parentPaneKey !== record.paneKey &&
          !merged.has(record.paneKey) &&
          presentKeys.has(record.paneKey)
        ) {
          merged.set(record.paneKey, record.parentPaneKey)
        }
      }
    }
    return merged.size > 0 ? merged : EMPTY_PARENT_PANE_KEYS
  }, [
    childClassification,
    projectSessions,
    retainedProjectSessions,
    allThreads,
    runtimeAgentOrchestrationByPaneKey
  ])

  const parentPaneKeyByChild = useProjectSessionParents(
    allThreads,
    defaultHostId,
    knownParents,
    projectSessions ? !badgeOnly : allThreads.length > 0
  )

  const childAgentPaneKeys = useMemo(
    () =>
      projectSessions
        ? EMPTY_PANE_KEYS
        : collectChildAgentPaneKeys(
            allThreads,
            runtimeAgentOrchestrationByPaneKey,
            parentPaneKeyByChild
          ),
    [projectSessions, allThreads, runtimeAgentOrchestrationByPaneKey, parentPaneKeyByChild]
  )

  const hiddenChildAgentPaneKeys =
    projectSessions || showChildAgents ? EMPTY_PANE_KEYS : childAgentPaneKeys

  return {
    parentPaneKeyByChild,
    childAgentPaneKeys,
    hiddenChildAgentPaneKeys
  }
}
