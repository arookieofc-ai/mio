import {
  AGENT_LIST_STATUS_RANK,
  agentListStatusNeedsYou,
  type AgentListVerdict
} from '../../../src/shared/agent-status/presentation/agent-list-status'
import type { RuntimeWorktreeAgentRow } from '../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import type { ConnectionState } from '../transport/connection/connection-state'
import {
  agentDotState,
  agentRowTimeAt,
  type AgentDotState
} from '../worktree/agent-lineage/agent-row-display'
import { rootAgentRowLineage, type AgentRowNode } from '../worktree/agent-lineage/agent-row-lineage'
import type { HomeAgentEntry, HostWorktreeInfo } from '../worktree/catalog/home-worktree-info'
import { agentListTitle } from './agent-list-row-text'

export type AgentStatusGroup = 'needs-you' | 'failed' | 'working' | 'done' | 'idle'

/** Desktop's status ranks cut into sections; only desktop's waiting-on-you states need the user. */
export function agentStatusGroup(state: AgentDotState): AgentStatusGroup {
  if (agentListStatusNeedsYou(state)) {
    return 'needs-you'
  }
  const rank = AGENT_LIST_STATUS_RANK[state]
  if (rank < AGENT_LIST_STATUS_RANK.working) {
    return 'failed'
  }
  if (rank <= AGENT_LIST_STATUS_RANK.monitoring) {
    return 'working'
  }
  return state === 'idle' ? 'idle' : 'done'
}

export type ListedAgentVerdict = Extract<AgentListVerdict, { listed: true }>

/** The desktop Agents list's row for this agent; undefined when the host sent no verdict. */
export function listedAgentVerdict(agent: RuntimeWorktreeAgentRow): ListedAgentVerdict | undefined {
  return agent.activity?.listed === true ? agent.activity : undefined
}

export type AgentListRow = Readonly<{
  key: string
  hostId: string
  entry: HomeAgentEntry
  title: string
  /** The title names a forked chat, drawn after the fork mark. */
  forked: boolean
  dotState: AgentDotState
  timeAt: number
  /** A copy from a read the desktop no longer backs: it claims no state. */
  stale: boolean
  /** Its desktop isn't connected, so the row can't open. */
  offline: boolean
  /** Its host's read verdict (a relayed host's is its own); undefined when it gave none, so the phone claims nothing. */
  unread?: boolean
  /** A finished turn its host can clear from its Agents list. */
  clearable: boolean
  depth: number
  /** Nested workers in tree order; empty when workers are hidden. */
  workers: readonly AgentListRow[]
}>

export type AgentListInput = Readonly<{
  /** Paired desktops in Home's order. */
  hosts: readonly { id: string }[]
  hostStates: Readonly<Record<string, ConnectionState>>
  worktreeInfo: Readonly<Record<string, HostWorktreeInfo>>
  now: number
  /** Writes sent but not yet read back, by row key. */
  pendingActivity?: Readonly<Record<string, { change: AgentActivityChange; through: number }>>
}>

/** A read or clear the phone asked its desktop for. */
export type AgentActivityChange = Readonly<{ unread: boolean } | { cleared: true }>

function keyPart(value: string): string {
  return value.replaceAll('%', '%25').replaceAll(':', '%3A')
}

export function agentListRowKey(hostId: string, paneKey: string, server?: string): string {
  return `${keyPart(hostId)}:${server ? `${server}:` : ''}${keyPart(paneKey)}`
}

export type HostAgents = {
  hostId: string
  roots: AgentListRow[]
  live: boolean
  offline: boolean
  seenAt?: number
}

export function hostAgents(input: AgentListInput, hostId: string): HostAgents {
  const info = input.worktreeInfo[hostId]
  const connected = input.hostStates[hostId] === 'connected'
  // Only this connection's own read may show states; anything else is what the agents last were.
  const liveAgents = connected && !info?.catalogUnavailable ? info?.agents : undefined
  const live = liveAgents !== undefined
  const rowKey = (server: string | undefined, paneKey: string) =>
    agentListRowKey(hostId, paneKey, server)
  const pending = (key: string, entry: HomeAgentEntry) => {
    const write = input.pendingActivity?.[key]
    const verdict = listedAgentVerdict(entry.agent)
    if (
      !write ||
      !verdict ||
      Math.max(verdict.sortAt, entry.agent.stateStartedAt) > write.through
    ) {
      return undefined
    }
    return 'cleared' in write.change && !verdict.clearable ? undefined : write.change
  }
  // Only what the desktop lists, less what the phone just cleared; a cleared agent's workers stay, as roots.
  const entries = (liveAgents ?? info?.lastSeenAgents ?? info?.agents ?? []).filter((entry) => {
    const change = pending(rowKey(entry.executionHost?.id, entry.agent.paneKey), entry)
    return entry.agent.activity?.listed !== false && !(change && 'cleared' in change)
  })
  const entryByPaneKey = new Map(entries.map((entry) => [entry.agent.paneKey, entry]))
  const toRow = (node: AgentRowNode, depth: number): AgentListRow | null => {
    const entry = entryByPaneKey.get(node.row.paneKey)
    if (!entry) {
      return null
    }
    const { agent } = entry
    const key = rowKey(entry.executionHost?.id, agent.paneKey)
    const verdict = listedAgentVerdict(agent)
    const liveVerdict = live ? verdict : undefined
    const change = pending(key, entry)
    const title = verdict?.title.trim() || agentListTitle(agent)
    return {
      key,
      hostId,
      entry,
      title,
      forked: agent.conversationForked === true && title === agent.conversationName?.trim(),
      dotState: !live ? 'idle' : verdict ? verdict.status : agentDotState(agent, input.now),
      timeAt: verdict?.sortAt ?? agentRowTimeAt(agent),
      stale: !live,
      offline: !connected,
      // Read state is the host's call; a host that sends none gets no bell and no actions.
      unread: liveVerdict
        ? change && 'unread' in change
          ? change.unread
          : liveVerdict.unread
        : undefined,
      clearable: liveVerdict?.clearable === true && !agentListStatusNeedsYou(liveVerdict.status),
      depth,
      workers: node.children.flatMap((child) => descendants(child, depth + 1))
    }
  }
  const descendants = (node: AgentRowNode, depth: number): AgentListRow[] => {
    const row = toRow(node, depth)
    return row ? [{ ...row, workers: [] }, ...row.workers] : []
  }
  // Lineage spans the desktop: a coordinator's workers often run in other workspaces. Desktop's
  // own nesting wins where it gave a verdict.
  const lineage = entries.map(({ agent }) => {
    const verdict = listedAgentVerdict(agent)
    return verdict ? { ...agent, parentPaneKey: verdict.childOf ?? null } : agent
  })
  const roots = rootAgentRowLineage(lineage)
    .map((node) => toRow(node, 0))
    .filter((row): row is AgentListRow => row !== null)
  return { hostId, roots, live, offline: !connected, seenAt: info?.countsProvenAt }
}

export function everyRow(roots: readonly AgentListRow[]): AgentListRow[] {
  return roots.flatMap((row) => [row, ...row.workers])
}

export const asTopLevel = (row: AgentListRow): AgentListRow => ({ ...row, depth: 0, workers: [] })

export const newestFirst = (a: AgentListRow, b: AgentListRow): number => b.timeAt - a.timeAt

/** Desktop's status order, newest first within a status. */
export const byStatusThenRecent = (a: AgentListRow, b: AgentListRow): number =>
  AGENT_LIST_STATUS_RANK[a.dotState] - AGENT_LIST_STATUS_RANK[b.dotState] || newestFirst(a, b)

export function rowNeedsYou(row: AgentListRow): boolean {
  return !row.stale && agentStatusGroup(row.dotState) === 'needs-you'
}

function selectFeedAgentRows(input: AgentListInput, include: (row: AgentListRow) => boolean) {
  return input.hosts
    .flatMap((host) => everyRow(hostAgents(input, host.id).roots))
    .filter(include)
    .map(asTopLevel)
    .sort(byStatusThenRecent)
}

/** Live agents that need the user, workers included: Feed's rows and both badge counts. */
export function selectAgentsNeedingYou(input: AgentListInput): AgentListRow[] {
  return selectFeedAgentRows(input, rowNeedsYou)
}

/** Live agents that need the user or are working, workers included: Feed's Active rows. */
export function selectActiveAgents(input: AgentListInput): AgentListRow[] {
  return selectFeedAgentRows(input, (row) => {
    const group = agentStatusGroup(row.dotState)
    return !row.stale && (group === 'needs-you' || group === 'working')
  })
}

export function countAgentsNeedingYouByHost(
  rows: readonly AgentListRow[]
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const row of rows) {
    counts[row.hostId] = (counts[row.hostId] ?? 0) + 1
  }
  return counts
}
