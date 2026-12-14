// Durable host-clock lifecycle endpoints/provider durations keep settled timing identical on desktop/mobile without client clocks.

import { agentJournalSubmissionKey } from '../journal/agent-session-journal-item-key'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission,
  AgentJournalTurnLifecycle,
  AgentJournalTurnLifecycleState
} from '../journal/agent-session-journal-types'
import { appendedOutsideTurnAnchors } from './structured-agent-session-turn-append'
import {
  readAgentJournalTurnFields,
  readAgentJournalTurnOutcome
} from '../lifecycle/records/agent-session-turn-record'
import {
  agentTurnVerdict,
  type AgentTurnOutcome
} from '../../agent-status/lifecycle/agent-turn-outcome'
import {
  selectStructuredAgentTurnAnchors,
  structuredAgentTurnAnchors
} from '../../native-chat/transcript/turns/native-chat-turn-membership'
import type {
  NativeChatSettledTurn,
  NativeChatSettledTurns
} from '../../native-chat/transcript/turns/native-chat-turn-status'
import type { AgentSessionLatestTurn } from '../agent-session-wire'

export type StructuredAgentTurnTiming = {
  state: AgentJournalTurnLifecycleState
  /** Host clock at provider turn-start receipt. */
  startedAt: number
  /** Opening send’s host clock; absent for resumed/history turns or older hosts. */
  requestedAt?: number
  /** Host clock at the terminal provider event; absent while running or unverifiable. */
  completedAt?: number
  /** The provider's own measurement; used when exact host endpoints are unavailable. */
  durationMs?: number
  /** Row append’s host clock; subtract start-to-append lag from the live anchor. */
  observedAt: number
  /** The turn's verdict, the provider's or the host-observed end's; absent when unknown. */
  verdict?: AgentTurnOutcome
}

function readTiming(
  turn: AgentJournalTurnLifecycle,
  observedAt: number
): StructuredAgentTurnTiming | null {
  const { state, startedAt, requestedAt, completedAt, durationMs } = turn
  if (startedAt === undefined || !Number.isFinite(startedAt) || startedAt <= 0) {
    return null
  }
  const requested =
    requestedAt !== undefined && Number.isFinite(requestedAt) && requestedAt > 0
      ? requestedAt
      : undefined
  const end =
    completedAt !== undefined && Number.isFinite(completedAt) && completedAt >= startedAt
      ? completedAt
      : undefined
  const measured =
    durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= 0
      ? durationMs
      : undefined
  const verdict = agentTurnVerdict({ state, outcome: readAgentJournalTurnOutcome(turn) })
  return {
    state,
    startedAt,
    ...(requested !== undefined ? { requestedAt: requested } : {}),
    ...(end !== undefined ? { completedAt: end } : {}),
    ...(measured !== undefined ? { durationMs: measured } : {}),
    observedAt,
    ...(verdict ? { verdict } : {})
  }
}

/** The turn's opening send still awaits the host's answer, so its clock has not started. */
export function structuredAgentTurnOpeningSendPending(
  turnKey: string | undefined,
  submissions: readonly AgentJournalSubmission[] = []
): boolean {
  return (
    turnKey !== undefined &&
    submissions.some(
      (submission) =>
        submission.dispatchState === 'pending' &&
        agentJournalSubmissionKey(submission.clientMessageId) === turnKey
    )
  )
}

/** Whole seconds a settled turn ran, or null when the host never observed its end. */
export function completedStructuredAgentTurnSeconds(
  timing: StructuredAgentTurnTiming | null | undefined
): number | null {
  if (!timing || (timing.state !== 'completed' && timing.state !== 'interrupted')) {
    return null
  }
  // A host-sent turn uses the live clock's own interval, so "Worked for" matches what it counted.
  if (timing.requestedAt !== undefined && timing.completedAt !== undefined) {
    return Math.max(0, Math.floor((timing.completedAt - timing.startedAt) / 1000))
  }
  if (timing.durationMs !== undefined) {
    return Math.floor(timing.durationMs / 1000)
  }
  return timing.completedAt !== undefined
    ? Math.max(0, Math.floor((timing.completedAt - timing.startedAt) / 1000))
    : null
}

/** Convert elapsed host-only differences onto the client’s firstSeen clock to avoid skew. With hostNow, include pre-attach elapsed;
 * otherwise subtract only known start-to-append lag. Never subtract timestamps from different clocks. */
export function structuredAgentTurnLocalStartedAt(
  timing: StructuredAgentTurnTiming,
  firstSeenAt: number,
  hostNow?: number
): number {
  const hostElapsed =
    hostNow !== undefined && Number.isFinite(hostNow)
      ? hostNow - timing.startedAt
      : timing.observedAt - timing.startedAt
  // Clamp NTP-induced negative host elapsed so the counter cannot run backwards.
  return firstSeenAt - Math.max(0, hostElapsed)
}

function turnBarsFromAnchors(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  turnId: string | null,
  latestTurn: AgentSessionLatestTurn | null | undefined,
  anchors: ReadonlyMap<string, string>
) {
  const settledTurns = new Map<string, NativeChatSettledTurn | null>()
  let runningTiming: StructuredAgentTurnTiming | null | undefined
  for (const item of items) {
    const turn = readAgentJournalTurnFields(item.body)
    if (!turn) {
      continue
    }
    const anchor = anchors.get(item.itemId)
    if (anchor === undefined) {
      continue
    }
    const timing = readTiming(turn, item.observedAt)
    if (turnId !== null && turn.turnId === turnId) {
      runningTiming = timing
    }
    if (!timing && turn.state !== 'unverifiable') {
      continue
    }
    const workedSeconds = completedStructuredAgentTurnSeconds(timing)
    settledTurns.set(
      anchor,
      workedSeconds === null || timing === null
        ? null
        : {
            startedAt: timing.startedAt,
            workedSeconds,
            ...(timing.verdict ? { verdict: timing.verdict } : {})
          }
    )
  }
  for (const submission of submissions) {
    const userItemId = agentJournalSubmissionKey(submission.clientMessageId)
    if (submission.dispatchState === 'rejected' && !settledTurns.has(userItemId)) {
      settledTurns.set(userItemId, null)
    }
  }
  if (runningTiming === undefined && turnId !== null && latestTurn?.turn.turnId === turnId) {
    runningTiming = readTiming(latestTurn.turn, latestTurn.observedAt)
  }
  return { settledTurns, runningTiming: runningTiming ?? null }
}

/** Scan once for settled/running timings; nativeChatTurnMembership separately chooses the running bar. */
export function selectStructuredAgentTurnBars(
  items: readonly AgentJournalRenderItem[],
  submissions: readonly AgentJournalSubmission[],
  turnId: string | null,
  /** The host's newest turn record, which times a running turn whose row is not loaded. */
  latestTurn?: AgentSessionLatestTurn | null
): {
  settledTurns: NativeChatSettledTurns
  runningTiming: StructuredAgentTurnTiming | null
} {
  const anchors = structuredAgentTurnAnchors(items, submissions)
  return turnBarsFromAnchors(items, submissions, turnId, latestTurn, anchors)
}

export function createTurnBarSelector(): typeof selectStructuredAgentTurnBars {
  let prior:
    | {
        items: readonly AgentJournalRenderItem[]
        submissions: readonly AgentJournalSubmission[]
        turnId: string | null
        latestTurn?: AgentSessionLatestTurn | null
        bars: ReturnType<typeof selectStructuredAgentTurnBars>
      }
    | undefined
  return (items, submissions, turnId, latestTurn) => {
    if (
      prior &&
      prior.turnId === turnId &&
      prior.latestTurn === latestTurn &&
      prior.submissions === submissions &&
      (prior.items === items || appendedOutsideTurnAnchors(prior.items, items, submissions))
    ) {
      prior.items = items
      return prior.bars
    }
    const anchors = selectStructuredAgentTurnAnchors(items, submissions)
    const bars = turnBarsFromAnchors(items, submissions, turnId, latestTurn, anchors)
    prior = { items, submissions, turnId, latestTurn, bars }
    return bars
  }
}
