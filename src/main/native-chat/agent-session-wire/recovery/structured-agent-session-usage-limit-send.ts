import type { UsageLimitAccountHolds } from './structured-agent-session-usage-limit-account-hold'
import type { UsageLimitColdCuts } from './structured-agent-session-usage-limit-cold-cuts'
import { AgentSessionPreDispatchError } from '../operations/structured-agent-session-operation-settlement'
import { RestartContinuationSupersededError } from './structured-agent-session-restart-continuation'
import { usageLimitContinueMutation } from './structured-agent-session-usage-limit-continue-message'
import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'
import {
  switchFreeIdentity as attemptIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'

/** Sends per 10 s pass; 64 limited chats freed by one reset start over about 5 minutes. */
export const USAGE_LIMIT_CONTINUE_SENDS_PER_PASS = 2
/** Restarts counted at once before the next stopped chat waits. Work Mio did not restart never
 *  counts: a host busier than this would hold a stopped chat for good. */
const USAGE_LIMIT_CONTINUE_MAX_RESTARTS = 12
/** One idle reading can fall between a turn's writes; a restart is done once it stays idle this long. */
const USAGE_LIMIT_RESTART_IDLE_MS = 5000
/** A restart waiting on a person or a background task never reads idle; it stops counting here. */
const USAGE_LIMIT_RESTART_HOLD_MS = 10 * 60_000

export type UsageLimitRestart = { at: number; idleSince?: number }

export type UsageLimitContinueSendCut = HostUsageLimitCut & {
  resetsAt: number
  turnEndedAt: number
}
/** Sends the oldest due continues, a few per pass. A chat with no live agent takes one of the
 *  restart slots and keeps it until it has finished or held it too long. */
export async function sendDueUsageLimitContinues(args: {
  due: { id: string; cut: UsageLimitContinueSendCut; at: number; send?: () => Promise<void> }[]
  deps: Pick<UsageLimitContinueDeps, 'agentBusy' | 'hasLiveAgent' | 'now'>
  restarts: Map<string, UsageLimitRestart>
  send: (id: string, cut: UsageLimitContinueSendCut) => Promise<void>
}): Promise<void> {
  const { due, deps, restarts, send } = args
  due.sort((a, b) => a.at - b.at || a.cut.resetsAt - b.cut.resetsAt)
  const now = deps.now()
  for (const [id, restart] of restarts) {
    const idleSince = deps.agentBusy?.(id) ? undefined : (restart.idleSince ?? now)
    if (
      now - restart.at >= USAGE_LIMIT_RESTART_HOLD_MS ||
      (idleSince !== undefined && now - idleSince >= USAGE_LIMIT_RESTART_IDLE_MS)
    ) {
      restarts.delete(id)
    } else {
      restart.idleSince = idleSince
    }
  }
  let sent = 0
  for (const next of due) {
    if (sent >= USAGE_LIMIT_CONTINUE_SENDS_PER_PASS) {
      break
    }
    if (deps.agentBusy && !deps.hasLiveAgent?.(next.id) && !restarts.has(next.id)) {
      if (restarts.size >= USAGE_LIMIT_CONTINUE_MAX_RESTARTS) {
        continue
      }
      // Taken before the send: acceptance can precede delivery.
      restarts.set(next.id, { at: now })
    }
    await (next.send ? next.send() : send(next.id, next.cut))
    sent += 1
  }
}

/** `identity` names the journal's cut, not a reset a switch or room derived: a reading that comes
 *  and goes never clears an unconfirmed send. */
export type UsageLimitAttempt = {
  identity: string
  count: number
  at: number
  unconfirmed?: boolean
}

export async function sendUsageLimitContinue(args: {
  id: string
  cut: UsageLimitContinueSendCut
  deps: UsageLimitContinueDeps
  attempts: Map<string, UsageLimitAttempt>
  cold: UsageLimitColdCuts
  holds: UsageLimitAccountHolds
  eligible: (id: string, cut: HostUsageLimitCut) => cut is UsageLimitContinueSendCut
  selected?: () => boolean
  ready?: (id: string, cut: UsageLimitContinueSendCut) => boolean
  onAccepted?: () => void
  onTerminalFailure?: (reason: 'superseded' | 'failed') => void
}): Promise<void> {
  const { id, cut, deps, attempts, cold, holds, eligible, onAccepted, onTerminalFailure } = args
  async function deferUnchangedCut(at: number): Promise<boolean> {
    const current = await cold.read(id)
    // Admission also refuses temporary backlog; yield the next passes without spending a failure.
    const key = attemptIdentity(cut)
    if (current && attemptIdentity(current) === key) {
      attempts.set(id, { identity: key, count: attempts.get(id)?.count ?? 0, at })
      return true
    }
    attempts.delete(id)
    return false
  }

  // Earlier sends take time; moved sources resolve again, once per new witness for every chat.
  if (!holds.bindingHolds(id, deps.host, holds.attributionBinding(id))) {
    await holds.attribute(id, deps.host, cut, deps.now())
  }
  // Still moving: yield without spending an attempt; a later pass resolves on settled sources.
  const binding = holds.attributionBinding(id)
  if (binding?.runtimeFence === undefined || !holds.bindingHolds(id, deps.host, binding)) {
    if (!(await deferUnchangedCut(deps.now()))) {
      onTerminalFailure?.('superseded')
    }
    return
  }
  // The reading is live: one that arrived during earlier sends holds this one.
  const ready = (current: UsageLimitContinueSendCut) =>
    args.selected
      ? args.selected() &&
        (args.ready ? args.ready(id, current) : holds.movedAndDue(id, current, deps.now()))
      : holds.ready(id, current, deps.now())
  if (!ready(cut)) {
    deps.publish(id)
    return
  }
  const at = deps.now()
  const { runtimeFence, launchFence } = binding
  const attempt: UsageLimitAttempt = {
    identity: attemptIdentity(cut),
    count: (attempts.get(id)?.count ?? 0) + 1,
    at
  }
  try {
    const mutation = await usageLimitContinueMutation({
      sessionId: id,
      cut,
      at,
      expectedRuntimeFence: runtimeFence
    })
    const result = await deps.send({
      ...mutation,
      expectedContinuationLaunch: { runtimeFence, launchFence },
      beforeRun: async () => {
        const read = await cold.read(id)
        const current = read && holds.withSwitchReset(id, read)
        if (
          !current ||
          attemptIdentity(current) !== attemptIdentity(cut) ||
          !eligible(id, current) ||
          !holds.bindingHolds(id, deps.host, binding) ||
          !ready(current)
        ) {
          throw new RestartContinuationSupersededError()
        }
      }
    })
    if (result.ok) {
      onAccepted?.()
      void deps.resumeStoppedGoal?.(id, mutation.envelope.clientOperationId)
      return
    }
    const refusal = result.refusal.details?.reason
    if (refusal === 'continuationSuperseded') {
      if (!(await deferUnchangedCut(at))) {
        onTerminalFailure?.('superseded')
      }
      return
    }
    attempts.set(id, attempt)
    if (attempt.count >= 5) {
      onTerminalFailure?.('failed')
    }
  } catch (error) {
    if (error instanceof RestartContinuationSupersededError) {
      if (!(await deferUnchangedCut(at))) {
        onTerminalFailure?.('superseded')
      }
      return
    }
    // An exception cannot prove the message was refused before acceptance; never send it twice.
    const nextAttempt =
      error instanceof AgentSessionPreDispatchError ? attempt : { ...attempt, unconfirmed: true }
    attempts.set(id, nextAttempt)
    deps.host.logger.warn('automatic continue could not be confirmed', {
      scope: 'usage-limit-continue',
      sessionId: id,
      error
    })
    if (nextAttempt.unconfirmed || nextAttempt.count >= 5) {
      onTerminalFailure?.('failed')
    }
  }
  deps.publish(id)
}
