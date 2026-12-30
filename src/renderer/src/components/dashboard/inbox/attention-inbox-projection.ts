import type {
  AgentStatusState,
  AgentType
} from '../../../../../shared/agent-status/contracts/agent-status-types'
import type {
  AttentionEvent,
  AttentionEventState
} from '../../../../../shared/attention/attention-event-contract'
import { AttentionEventLedger } from '../../../../../shared/attention/attention-event-ledger'
import type { AttentionEventStore } from '../../../../../shared/attention/attention-event-store'
import { agentVerdictDisplayMark } from '../../../../../shared/agent-status/lifecycle/agent-main-agent-verdict'
import type {
  DashboardCard,
  DashboardCardHostKind,
  DashboardCardWorkspaceKind
} from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import type { AgentPaneThread } from '@/components/activity/threads/activity-thread-types'
import {
  attentionEventFor,
  orchestrationAttentionStatus,
  orchestrationForActivityThread
} from './attention-inbox-event-projection'
import { newestFirst, sortInbox } from './attention-inbox-filters'

export { attentionItemKey } from './attention-inbox-event-projection'
export { countAttentionInboxStatuses, filterAttentionInboxItems } from './attention-inbox-filters'

export type AttentionStatus = AttentionEventState
export type AwayGroup = 'needs-you' | 'failed' | 'done'
export type AttentionInboxFilter = AttentionStatus | 'all'
export type AwaySummarySurface = 'dashboard' | 'activity'

/** One agent pane as the inbox sees it; identity stays composite so hosts never collide. */
export type AttentionInboxItem = {
  id: string
  paneKey: string
  source: 'dashboard' | 'activity'
  status: AttentionStatus
  title: string
  preview: string
  askSummary?: string
  agentType: AgentType
  repoName: string
  worktreeName: string
  executionHostId?: ExecutionHostId
  hostKind?: DashboardCardHostKind
  hostLabel?: string
  workspaceKind?: DashboardCardWorkspaceKind
  /** State entry or completion time; the away cursor compares against this. */
  timestamp: number
  unseen: boolean
  attentionEvent: AttentionEvent
}

export type AwaySummaryGroups = {
  needsYou: AttentionInboxItem[]
  failed: AttentionInboxItem[]
  done: AttentionInboxItem[]
}

function dashboardStatus(card: DashboardCard): AttentionStatus {
  // A failed verdict keeps its summary slot even though the card stays in Done for stable columns.
  if (card.verdict === 'failed') {
    return 'failed'
  }
  const orchestrationStatus = orchestrationAttentionStatus(card.orchestration)
  if (orchestrationStatus !== null) {
    return orchestrationStatus
  }
  if (card.bucket === 'attention') {
    return 'needs-you'
  }
  if (card.bucket === 'working') {
    return 'working'
  }
  return 'done'
}

function dashboardTitle(card: DashboardCard): string {
  return card.conversationName ?? card.task ?? card.worktreeName
}

function dashboardPreview(card: DashboardCard): string {
  return card.askSummary ?? card.lastAgentMessage ?? card.lastUserMessage ?? ''
}

function dashboardTimestamp(card: DashboardCard): number {
  return card.stateChangedAt || card.finishedAt || card.startedAt
}

export function attentionItemFromDashboardCard(card: DashboardCard): AttentionInboxItem {
  const status = dashboardStatus(card)
  const timestamp = dashboardTimestamp(card)
  const attentionEvent = attentionEventFor({
    paneKey: card.paneKey,
    executionHostId: card.executionHostId,
    status,
    timestamp,
    orchestration: card.orchestration
  })
  const item: AttentionInboxItem = {
    id: attentionEvent.dedupeKey,
    paneKey: card.paneKey,
    source: 'dashboard',
    status,
    title: dashboardTitle(card),
    preview: dashboardPreview(card),
    agentType: card.agentType,
    repoName: card.repoName,
    worktreeName: card.worktreeName,
    timestamp,
    unseen: card.unseen,
    attentionEvent
  }
  const optional: Partial<AttentionInboxItem> = {}
  if (card.executionHostId !== undefined) {
    optional.executionHostId = card.executionHostId
  }
  if (card.hostKind !== undefined) {
    optional.hostKind = card.hostKind
  }
  if (card.hostLabel !== undefined) {
    optional.hostLabel = card.hostLabel
  }
  if (card.workspaceKind !== undefined) {
    optional.workspaceKind = card.workspaceKind
  }
  if (card.askSummary !== undefined) {
    optional.askSummary = card.askSummary
  }
  return { ...item, ...optional }
}

type HistoricalState = Exclude<AgentStatusState, 'working'>

function historicalVerdictState(thread: AgentPaneThread): HistoricalState | null {
  const paneState = thread.paneEntry?.state ?? thread.latestEvent?.state
  return paneState === 'blocked' || paneState === 'waiting' || paneState === 'done'
    ? paneState
    : null
}

function activityStatus(thread: AgentPaneThread): AttentionStatus {
  const entry = thread.currentAgentEntry ?? thread.paneEntry ?? thread.latestEvent?.entry
  if (entry && agentVerdictDisplayMark(entry) === 'failed') {
    return 'failed'
  }
  const orchestrationStatus = orchestrationAttentionStatus(orchestrationForActivityThread(thread))
  if (orchestrationStatus !== null) {
    return orchestrationStatus
  }
  const state = thread.currentAgentState ?? historicalVerdictState(thread)
  if (state === 'blocked' || state === 'waiting') {
    return 'needs-you'
  }
  // Monitoring and unverifiable rows are live work, not inbox news.
  if (state === 'working' || state === 'monitoring') {
    return 'working'
  }
  return 'done'
}

function hostKindFor(executionHostId: ExecutionHostId): DashboardCardHostKind {
  if (executionHostId.startsWith('ssh:')) {
    return 'ssh'
  }
  return executionHostId.startsWith('runtime:') ? 'remote' : 'local'
}

export function attentionItemFromActivityThread(
  thread: AgentPaneThread,
  defaultHostId: ExecutionHostId
): AttentionInboxItem {
  const orchestration = orchestrationForActivityThread(thread)
  const executionHostId = getWorktreeExecutionHostId(
    thread.worktree,
    thread.repo ?? undefined,
    defaultHostId
  )
  const status = activityStatus(thread)
  const attentionEvent = attentionEventFor({
    paneKey: thread.paneKey,
    executionHostId,
    status,
    timestamp: thread.latestTimestamp,
    orchestration
  })
  return {
    id: attentionEvent.dedupeKey,
    paneKey: thread.paneKey,
    source: 'activity',
    status,
    title: thread.paneTitle,
    preview: thread.responsePreview,
    agentType: thread.agentType,
    repoName: thread.repo?.displayName ?? thread.worktree.displayName,
    worktreeName: thread.worktree.displayName,
    executionHostId,
    hostKind: hostKindFor(executionHostId),
    workspaceKind: thread.repo && isFolderRepo(thread.repo) ? 'folder' : 'worktree',
    timestamp: thread.latestTimestamp,
    unseen: thread.unread,
    attentionEvent
  }
}

/** Keep the newest row per composite pane identity; idle cards carry no inbox news. */
export function dedupeAttentionItems(
  items: AttentionInboxItem[],
  attentionEventStore?: AttentionEventStore
): AttentionInboxItem[] {
  const ledger = new AttentionEventLedger()
  const firstItemByEventId = new Map<string, AttentionInboxItem>()
  for (const item of items) {
    ledger.upsert(item.attentionEvent)
    if (!firstItemByEventId.has(item.attentionEvent.eventId)) {
      firstItemByEventId.set(item.attentionEvent.eventId, item)
    }
  }
  const deduped = ledger.list().flatMap((event) => {
    const item = firstItemByEventId.get(event.eventId)
    return item ? [item] : []
  })
  if (!attentionEventStore) {
    return deduped
  }
  return deduped.map((item) => {
    const attentionEvent = attentionEventStore.ingest(item.attentionEvent)
    return {
      ...item,
      attentionEvent,
      unseen: item.unseen && !attentionEventStore.isAcknowledged(attentionEvent)
    }
  })
}

export function buildAttentionInboxItems(
  cards: readonly DashboardCard[],
  threads: readonly AgentPaneThread[] = [],
  defaultHostId: ExecutionHostId = 'local',
  attentionEventStore?: AttentionEventStore
): AttentionInboxItem[] {
  const items = [
    ...cards.filter((card) => card.bucket !== 'idle').map(attentionItemFromDashboardCard),
    ...threads.map((thread) => attentionItemFromActivityThread(thread, defaultHostId))
  ]
  return sortInbox(dedupeAttentionItems(items, attentionEventStore))
}

/** Recapping needs a real cursor; without one, only unacknowledged news counts as unseen. */
function recapVisible(item: AttentionInboxItem, seenAt: number | null): boolean {
  return item.unseen || (seenAt !== null && item.timestamp > seenAt)
}

/** Needs-you rows never age out; failures and completions follow the real seen cursor. */
export function buildAwaySummaryGroups(
  items: readonly AttentionInboxItem[],
  seenAt: number | null
): AwaySummaryGroups {
  const deduped = dedupeAttentionItems([...items])
  const needsYou: AttentionInboxItem[] = []
  const failed: AttentionInboxItem[] = []
  const done: AttentionInboxItem[] = []
  for (const item of deduped) {
    if (item.status === 'needs-you') {
      needsYou.push(item)
    } else if (item.status === 'failed' && recapVisible(item, seenAt)) {
      failed.push(item)
    } else if (item.status === 'done' && recapVisible(item, seenAt)) {
      done.push(item)
    }
  }
  return {
    needsYou: needsYou.sort(newestFirst),
    failed: failed.sort(newestFirst),
    done: done.sort(newestFirst)
  }
}

export function awaySummaryGroupsAreEmpty(groups: AwaySummaryGroups): boolean {
  return groups.needsYou.length + groups.failed.length + groups.done.length === 0
}
