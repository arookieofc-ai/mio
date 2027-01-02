import type { AgentCompletionIdentityScope } from './agent-completion-identity-store'

type LifecycleState = {
  workingStatusObserved: boolean
  lastCompletionToken: string | null
  lastCompletionAt: number
  lastCompletedTurn: number | null
  lastCompletionSource: 'hook' | 'title' | 'process-exit' | null
  lastCompletionIdentity: unknown
  lastAttentionToken: string | null
  requiresFreshWorking: boolean
  pendingHookDoneTimer: ReturnType<typeof setTimeout> | null
}

type LifecycleOptions = {
  state: LifecycleState
  processState: { disposed: boolean; lastForegroundAgent: unknown; hasAgentRunEvidence: boolean }
  identityScope: AgentCompletionIdentityScope
  clearPendingHookDone: () => void
  dropPendingTitle: () => void
  incrementGeneration: () => void
  clearPollTimer: () => void
  isLive: () => boolean
  clearEvidence: () => void
  clearTitleStatus: () => void
}

export function createAgentCompletionLifecycle({
  state,
  processState,
  identityScope,
  clearPendingHookDone,
  dropPendingTitle,
  incrementGeneration,
  clearPollTimer,
  isLive,
  clearEvidence,
  clearTitleStatus
}: LifecycleOptions) {
  function resetCompletionState(options: { requireFreshWorking?: boolean } = {}): void {
    clearPendingHookDone()
    dropPendingTitle()
    clearEvidence()
    clearTitleStatus()
    state.workingStatusObserved = false
    state.lastCompletionToken = null
    state.lastCompletionAt = 0
    state.lastCompletedTurn = null
    state.lastCompletionSource = null
    state.lastCompletionIdentity = null
    state.lastAttentionToken = null
    processState.lastForegroundAgent = null
    processState.hasAgentRunEvidence = false
    state.requiresFreshWorking = options.requireFreshWorking ?? false
    incrementGeneration()
    identityScope.clearWorkingBoundary()
  }

  function dispose(): void {
    if (processState.disposed) {
      return
    }
    processState.disposed = true
    clearPollTimer()
    clearPendingHookDone()
    dropPendingTitle()
    identityScope.clearWorkingBoundary()
    identityScope.dispose(isLive())
  }

  return {
    resetCompletionState,
    dispose,
    hasPendingHookDoneCompletion: () => state.pendingHookDoneTimer !== null
  }
}
