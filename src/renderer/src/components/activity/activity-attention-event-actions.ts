import { useCallback, useMemo } from 'react'
import type { AttentionEventStore } from '../../../../shared/attention/attention-event-store'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { attentionItemFromActivityThread } from '../dashboard/inbox/attention-inbox-projection'
import { getAttentionEventStore } from '../dashboard/inbox/attention-event-store'
import type { AgentPaneThread } from './threads/activity-thread-types'

type ActivityAttentionActionArgs = {
  paneKeys: readonly string[]
  allThreads: readonly AgentPaneThread[]
  defaultHostId: ExecutionHostId
  attentionEventStore: AttentionEventStore
}

function activityThreadsByPaneKey(
  threads: readonly AgentPaneThread[]
): ReadonlyMap<string, AgentPaneThread> {
  return new Map(threads.map((thread) => [thread.paneKey, thread]))
}

export function acknowledgeActivityAttentionThreads(
  args: ActivityAttentionActionArgs & {
    acknowledgeAgents: (paneKeys: string[], reads?: undefined, intent?: 'explicit') => void
    intent?: 'explicit'
  }
): void {
  args.acknowledgeAgents([...args.paneKeys], undefined, args.intent)
  const threadsByPaneKey = activityThreadsByPaneKey(args.allThreads)
  for (const paneKey of args.paneKeys) {
    const thread = threadsByPaneKey.get(paneKey)
    if (thread) {
      args.attentionEventStore.acknowledge(
        attentionItemFromActivityThread(thread, args.defaultHostId).attentionEvent
      )
    }
  }
}

export function unacknowledgeActivityAttentionThreads(
  args: ActivityAttentionActionArgs & {
    unacknowledgeAgents: (paneKeys: string[]) => void
  }
): void {
  args.unacknowledgeAgents([...args.paneKeys])
  const threadsByPaneKey = activityThreadsByPaneKey(args.allThreads)
  for (const paneKey of args.paneKeys) {
    const thread = threadsByPaneKey.get(paneKey)
    if (thread) {
      args.attentionEventStore.unacknowledge(
        attentionItemFromActivityThread(thread, args.defaultHostId).attentionEvent
      )
    }
  }
}

export function useActivityAttentionEventActions(args: {
  allThreads: readonly AgentPaneThread[]
  defaultHostId: ExecutionHostId
  acknowledgeAgents: (paneKeys: string[], reads?: undefined, intent?: 'explicit') => void
  unacknowledgeAgents: (paneKeys: string[]) => void
}): {
  attentionEventStore: AttentionEventStore
  acknowledgeActivityThreads: (paneKeys: readonly string[], intent?: 'explicit') => void
  unacknowledgeActivityThreads: (paneKeys: readonly string[]) => void
} {
  const attentionEventStore = useMemo(() => getAttentionEventStore(), [])
  const acknowledgeActivityThreads = useCallback(
    (paneKeys: readonly string[], intent?: 'explicit') =>
      acknowledgeActivityAttentionThreads({ ...args, attentionEventStore, paneKeys, intent }),
    [args, attentionEventStore]
  )
  const unacknowledgeActivityThreads = useCallback(
    (paneKeys: readonly string[]) =>
      unacknowledgeActivityAttentionThreads({ ...args, attentionEventStore, paneKeys }),
    [args, attentionEventStore]
  )
  return {
    attentionEventStore,
    acknowledgeActivityThreads,
    unacknowledgeActivityThreads
  }
}
