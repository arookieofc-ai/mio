import type { AgentStatus } from '../../../../../shared/agent-status/title/agent-title-core'
import type {
  AgentCompletionCoordinator,
  AgentCompletionCoordinatorOptions
} from './agent-completion-coordinator-types'
import { createAgentCompletionIdentityScope } from './agent-completion-identity-store'
import { createTitleCompletionClaim } from './agent-completion-title-claim'
import { createAgentCompletionProcessMonitor } from './agent-completion-process-monitor'
import { createPendingTitleController } from './agent-completion-pending-title'
import {
  createAgentCompletionNotificationController,
  type CompletionState
} from './agent-completion-notification-controller'
import { createAgentCompletionTitleObserver } from './agent-completion-title-observer'
import { createAgentCompletionHookObserver } from './agent-completion-hook-observer'
import { createAgentCompletionLifecycle } from './agent-completion-lifecycle'
import type { ProcessMonitorState } from './agent-completion-process-types'

const COMPLETION_REPLAY_GUARD_MS = 1_000

export function createAgentCompletionCoordinator(
  options: AgentCompletionCoordinatorOptions
): AgentCompletionCoordinator {
  const identityScope = createAgentCompletionIdentityScope(options.paneKey, options.statusLane)
  let agentIdentityEstablished = false
  let hasAgentRunEvidence = false
  let lastTitleStatus: AgentStatus | null = null
  const completionState: CompletionState = {
    currentTurn: 0,
    workingStatusObserved: false,
    requiresFreshWorking: false,
    lastCompletionToken: null,
    lastCompletionAt: 0,
    lastCompletedTurn: null,
    lastCompletionSource: null,
    lastCompletionIdentity: null,
    lastAttentionToken: null,
    pendingHookDoneTimer: null,
    pendingHookDoneTitle: null,
    pendingHookDonePayload: null
  }
  // Why: output/title activity can arrive before async PTY bind; only re-arm cadence after bind starts process tracking.
  const processState: ProcessMonitorState = {
    disposed: false,
    inspectionInFlight: false,
    inspectionGeneration: 0,
    consecutiveInspectionErrors: 0,
    pollTrackingStarted: false,
    pollTimer: null,
    pollTimerTier: null,
    lastPaneActivityAt: null,
    lastPacingActivityAt: null,
    readDueSince: null,
    inputOnlyReadDue: false,
    unresolvedFollowUps: 0,
    idleShellUnproven: false,
    foregroundIsCommand: false,
    hasAgentRunEvidence: false,
    pendingProcessExit: null,
    lastForegroundAgent: null,
    processSession: 0
  }
  const titleClaim = createTitleCompletionClaim({
    options,
    state: completionState,
    processState,
    identityScope,
    titleAgentIdentity: (title) => titleObserver.titleCompletionAgentIdentity(title),
    dispatchTitle: (title) => titleObserver.dispatchTitle(title)
  })
  const notification = createAgentCompletionNotificationController({
    options,
    state: completionState,
    processState,
    identityScope
  })
  let processMonitor!: ReturnType<typeof createAgentCompletionProcessMonitor>
  let pendingTitle!: ReturnType<typeof createPendingTitleController>
  let titleObserver!: ReturnType<typeof createAgentCompletionTitleObserver>

  function dropPendingTitle(): void {
    pendingTitle.drop()
    titleClaim.cancelOwnedIdle()
  }

  function establishAgentEvidence(): void {
    agentIdentityEstablished = true
    hasAgentRunEvidence = true
    processState.hasAgentRunEvidence = true
    processState.pendingProcessExit = null
    processMonitor?.scheduleNextPoll()
  }

  function clearAgentRunEvidence(): void {
    agentIdentityEstablished = false
    hasAgentRunEvidence = false
    completionState.workingStatusObserved = false
    processState.hasAgentRunEvidence = false
    processState.pendingProcessExit = null
    dropPendingTitle()
  }

  function dispatchPendingTitleIfEligible(): void {
    const currentPendingTitle = pendingTitle.get()
    if (
      !currentPendingTitle ||
      !currentPendingTitle.validatedByFreshInspection ||
      !agentIdentityEstablished ||
      !hasAgentRunEvidence
    ) {
      return
    }
    const title = currentPendingTitle.title
    dropPendingTitle()
    titleObserver.dispatchTitle(title)
  }

  function recordTitleWorking(title: string | null): boolean {
    // Why: hooks can report `done` before title tracking notices the next milestone, so the working title must cancel that provisional done.
    notification.clearPendingHookDone()
    if (
      completionState.lastCompletionSource === 'hook' &&
      Date.now() - completionState.lastCompletionAt < COMPLETION_REPLAY_GUARD_MS
    ) {
      return false
    }
    completionState.workingStatusObserved = true
    completionState.requiresFreshWorking = false
    // Why: the turn is tracked even on a hook-owned pane, in case its end turns out ambiguous.
    if (!titleClaim.keepsHookReceipt(title) && !identityScope.hasUnconsumedStampedTail()) {
      identityScope.deleteLast()
    }
    completionState.currentTurn += 1
    dropPendingTitle()
    return true
  }

  pendingTitle = createPendingTitleController({
    hasAgentEvidence: () => hasAgentRunEvidence,
    onEligible: dispatchPendingTitleIfEligible,
    onExpired: () => {},
    requestInspection: () => processMonitor.requestInspection('pending-title'),
    schedulePoll: () => processMonitor.scheduleNextPoll()
  })
  processMonitor = createAgentCompletionProcessMonitor({
    options,
    state: processState,
    pendingTitle,
    establishAgentEvidence,
    clearAgentRunEvidence,
    hasPendingHookDone: () => completionState.pendingHookDoneTimer !== null,
    dispatchCompletion: notification.dispatchCompletion
  })
  titleObserver = createAgentCompletionTitleObserver({
    getLastStatus: () => lastTitleStatus,
    setLastStatus: (status) => {
      lastTitleStatus = status
    },
    hasAgentEvidence: () => agentIdentityEstablished && hasAgentRunEvidence,
    establishAgentEvidence,
    recordPaneActivity: processMonitor.recordActivity,
    recordTitleWorking,
    holdTitleCompletionPending: pendingTitle.hold,
    hasPendingTitle: () => pendingTitle.get() !== null,
    dropPendingTitle,
    claimTitleCompletion: titleClaim.claim,
    dispatchTitleCompletion: (title) =>
      notification.dispatchCompletion('title', title, {
        completionIdentity: {
          source: 'title',
          identity: title,
          agentIdentity: titleObserver.titleCompletionAgentIdentity(title)
        }
      })
  })

  const hookObserver = createAgentCompletionHookObserver({
    options,
    state: completionState,
    identityScope,
    notification,
    establishAgentEvidence,
    recordPaneActivity: processMonitor.recordActivity,
    dropPendingTitle
  })

  const lifecycle = createAgentCompletionLifecycle({
    state: completionState,
    processState,
    identityScope,
    clearPendingHookDone: notification.clearPendingHookDone,
    dropPendingTitle,
    incrementGeneration: processMonitor.incrementGeneration,
    clearPollTimer: processMonitor.clearPollTimer,
    isLive: options.isLive,
    clearEvidence: () => {
      agentIdentityEstablished = false
      hasAgentRunEvidence = false
    },
    clearTitleStatus: () => {
      lastTitleStatus = null
    }
  })

  return {
    observeTitle: titleObserver.observeTitle,
    observeClassifiedTitleCompletion: titleObserver.observeClassifiedTitleCompletion,
    observeTitleWorking: () => {
      recordTitleWorking(null)
    },
    observeOutputActivity: processMonitor.recordActivity,
    observeHiddenOutputActivity: processMonitor.recordHiddenOutputActivity,
    observeForegroundChange: processMonitor.recordActivity,
    observeInputActivity: processMonitor.recordInputActivity,
    observeHookStatus: hookObserver.observeHookStatus,
    seedHookStatus: hookObserver.seedHookStatus,
    startProcessTracking: processMonitor.start,
    observeForegroundAgentProcess: processMonitor.observeRecognizedProcess,
    hasPendingHookDoneCompletion: lifecycle.hasPendingHookDoneCompletion,
    canAnnounceCompletion: notification.canAnnounceCompletion,
    resetCompletionState: lifecycle.resetCompletionState,
    dispose: lifecycle.dispose
  }
}
