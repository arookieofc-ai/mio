import { isRecognizedAgentType } from '../../../../../shared/agent-status/process/agent-process-recognition'
import type {
  AgentCompletionCoordinatorOptions,
  AgentCompletionStatusSnapshot
} from './agent-completion-coordinator-types'
import type {
  AgentCompletionIdentityScope,
  LastCompletionIdentity
} from './agent-completion-identity-store'
import type { createAgentCompletionNotificationController } from './agent-completion-notification-controller'
import { recordAgentFinishDropped } from '@/attention/agent-finish-drop-breadcrumb'

type HookObserverState = {
  workingStatusObserved: boolean
  requiresFreshWorking: boolean
  currentTurn: number
  lastCompletionIdentity: LastCompletionIdentity | null
  lastAttentionToken: string | null
  lastCompletionSource: 'hook' | 'title' | 'process-exit' | null
  lastCompletedTurn: number | null
  lastCompletionAt: number
  pendingHookDoneTimer: ReturnType<typeof setTimeout> | null
}

type HookObserverOptions = {
  options: AgentCompletionCoordinatorOptions
  state: HookObserverState
  identityScope: AgentCompletionIdentityScope
  notification: ReturnType<typeof createAgentCompletionNotificationController>
  establishAgentEvidence: () => void
  recordPaneActivity: () => void
  dropPendingTitle: () => void
}

function isFiniteTurnCompletedAt(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isAttentionHookState(state: AgentCompletionStatusSnapshot['state']): boolean {
  return state === 'waiting' || state === 'blocked'
}

export function createAgentCompletionHookObserver({
  options,
  state,
  identityScope,
  notification,
  establishAgentEvidence,
  recordPaneActivity,
  dropPendingTitle
}: HookObserverOptions) {
  function observeHookStatus(payload: AgentCompletionStatusSnapshot): void {
    recordPaneActivity()
    if (isRecognizedAgentType(payload.agentType)) {
      establishAgentEvidence()
    }
    if (payload.state === 'working') {
      const turnCompletedAt = isFiniteTurnCompletedAt(payload.turnCompletedAt)
        ? payload.turnCompletedAt
        : undefined
      if (turnCompletedAt !== undefined) {
        const alreadyHandled = identityScope.openStampedTail(turnCompletedAt)
        if (
          state.workingStatusObserved &&
          !alreadyHandled &&
          state.lastCompletionIdentity?.lastTurnCompletedAtNotified !== turnCompletedAt
        ) {
          const completionSnapshot = {
            ...payload,
            state: 'done' as const,
            stateStartedAt: turnCompletedAt,
            turnCompletedAt
          }
          const identity: LastCompletionIdentity = {
            source: 'hook',
            identity: notification.completionIdentityFor(
              'done',
              payload.agentType,
              turnCompletedAt
            ),
            agentIdentity: notification.hookCompletionAgentIdentity(payload),
            lastTurnCompletedAtNotified: turnCompletedAt
          }
          if (
            notification.dispatchCompletion('hook', payload.agentType ?? options.paneKey, {
              notifyWithoutLifecycle: true,
              agentStatus: completionSnapshot,
              completionIdentity: identity
            })
          ) {
            state.lastCompletionIdentity = identity
          }
        } else if (!state.workingStatusObserved) {
          identityScope.rememberTurnCompletedAt(turnCompletedAt)
        }
        options.dispatchHookLifecycle?.(payload)
        return
      }
      identityScope.clearOriginStampedTail()
      // Why: agent-only matching against the last turn's receipt would swallow this turn's exit or Done.
      identityScope.retirePreviousTurnCompletion()
      identityScope.recordWorkingBoundary(payload.stateStartedAt)
      notification.clearPendingHookDone()
      state.workingStatusObserved = true
      state.requiresFreshWorking = false
      state.lastCompletionIdentity = null
      state.lastAttentionToken = null
      state.currentTurn += 1
      dropPendingTitle()
      options.dispatchHookLifecycle?.(payload)
      return
    }
    if (isAttentionHookState(payload.state)) {
      notification.clearPendingHookDone()
      notification.dispatchAttention(payload)
      return
    }
    if (payload.state === 'done' && payload.sessionBoundary === true) {
      return
    }
    if (payload.state !== 'done') {
      return
    }
    const identity = notification.hookCompletionIdentity(payload)
    const turnCompletedAt = isFiniteTurnCompletedAt(payload.turnCompletedAt)
      ? payload.turnCompletedAt
      : undefined
    if (
      turnCompletedAt === undefined &&
      identityScope.consumePendingStampedTailForAgent(
        notification.hookCompletionAgentIdentity(payload),
        identity
      )
    ) {
      state.lastCompletionIdentity = identity
        ? {
            source: 'hook',
            identity,
            agentIdentity: notification.hookCompletionAgentIdentity(payload)
          }
        : null
      options.dispatchHookLifecycle?.(payload)
      return
    }
    if (
      turnCompletedAt !== undefined &&
      (identityScope.turnCompletedAtAlreadyHandled(turnCompletedAt) ||
        state.lastCompletionIdentity?.lastTurnCompletedAtNotified === turnCompletedAt ||
        state.lastCompletedTurn === state.currentTurn)
    ) {
      if (
        state.lastCompletionSource === 'hook' &&
        identity !== state.lastCompletionIdentity?.identity &&
        !identityScope.turnCompletedAtAlreadyHandled(turnCompletedAt) &&
        state.lastCompletionIdentity?.lastTurnCompletedAtNotified !== turnCompletedAt
      ) {
        // An earlier, different hook end used up this turn and no working state followed, so this
        // new end is swallowed. Revisions of the announced end and title or exit announcements are
        // not drops.
        recordAgentFinishDropped('turn-end-not-counted', { paneKey: options.paneKey })
      }
      identityScope.consumeStampedTail(turnCompletedAt)
      options.dispatchHookLifecycle?.(payload)
      return
    }
    if (
      identity &&
      state.lastCompletionIdentity?.source === 'hook' &&
      identity === state.lastCompletionIdentity.identity
    ) {
      if (state.pendingHookDoneTimer !== null) {
        notification.scheduleHookDoneCompletion(payload.agentType ?? options.paneKey, payload)
      }
      return
    }
    if (
      !state.workingStatusObserved &&
      state.lastCompletionSource === 'hook' &&
      state.lastCompletedTurn === state.currentTurn &&
      // Why: a new host turn-end stamp is a real end even right after a banner; replays restate it.
      (Date.now() - state.lastCompletionAt >= 1_000 || payload.turnEndedAt !== undefined)
    ) {
      state.currentTurn += 1
    }
    state.lastCompletionIdentity = identity
      ? {
          source: 'hook',
          identity,
          agentIdentity: notification.hookCompletionAgentIdentity(payload)
        }
      : null
    if (notification.doneShouldUseQuietWindow(payload)) {
      notification.scheduleHookDoneCompletion(payload.agentType ?? options.paneKey, payload)
      return
    }
    notification.dispatchCompletion('hook', payload.agentType ?? options.paneKey, {
      agentStatus: payload,
      ...(state.lastCompletionIdentity ? { completionIdentity: state.lastCompletionIdentity } : {})
    })
  }

  return {
    observeHookStatus,
    seedHookStatus: (payload: AgentCompletionStatusSnapshot) => {
      const { turnCompletedAt, ...unstampedPayload } = payload
      if (isFiniteTurnCompletedAt(turnCompletedAt)) {
        identityScope.rememberTurnCompletedAt(turnCompletedAt)
      }
      observeHookStatus(unstampedPayload)
    }
  }
}
