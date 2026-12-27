import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AttentionEventStore } from '../../../../shared/attention/attention-event-store'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  buildAttentionInboxItems,
  buildAwaySummaryGroups,
  type AttentionInboxItem,
  type AwaySummaryGroups
} from '../dashboard/inbox/attention-inbox-projection'
import { readAwaySeenAt, writeAwaySeenAt } from '../dashboard/inbox/attention-inbox-seen-cursor'
import type { AgentPaneThread } from './threads/activity-thread-types'

export function useActivityAttentionSummary(args: {
  allThreads: readonly AgentPaneThread[]
  defaultHostId: ExecutionHostId
  attentionEventStore: AttentionEventStore
  markAllThreadsRead: () => void
  canJumpToWorkspace: (thread: AgentPaneThread) => boolean
  jumpToWorkspace: (thread: AgentPaneThread) => void
  selectActivityThread: (thread: AgentPaneThread) => void
}): {
  awaySeenAt: number | null
  awayGroups: AwaySummaryGroups
  handleAwayOpen: (item: AttentionInboxItem) => void
  markAwaySeen: () => void
} {
  const [, setAttentionEventRevision] = useState(0)
  useEffect(
    () =>
      args.attentionEventStore.subscribe(() =>
        setAttentionEventRevision((revision) => revision + 1)
      ),
    [args.attentionEventStore]
  )
  const [awaySeenAt, setAwaySeenAt] = useState(() => readAwaySeenAt('activity'))
  const awayItems = buildAttentionInboxItems(
    [],
    args.allThreads,
    args.defaultHostId,
    args.attentionEventStore
  )
  const awayGroups = useMemo(
    () => buildAwaySummaryGroups(awayItems, awaySeenAt),
    [awayItems, awaySeenAt]
  )
  const markAwaySeen = useCallback(() => {
    const seenAt = Date.now()
    setAwaySeenAt(seenAt)
    writeAwaySeenAt('activity', seenAt)
    for (const item of awayItems) {
      args.attentionEventStore.acknowledge(item.attentionEvent, seenAt)
    }
    args.markAllThreadsRead()
  }, [args, awayItems])
  const handleAwayOpen = useCallback(
    (item: AttentionInboxItem) => {
      const thread = args.allThreads.find((candidate) => candidate.paneKey === item.paneKey)
      if (!thread) {
        return
      }
      if (args.canJumpToWorkspace(thread)) {
        args.jumpToWorkspace(thread)
      } else {
        args.selectActivityThread(thread)
      }
    },
    [args]
  )
  return { awaySeenAt, awayGroups, handleAwayOpen, markAwaySeen }
}
