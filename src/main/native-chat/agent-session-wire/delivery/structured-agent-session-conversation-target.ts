import { createQueuedTargetCommit } from '../operations/structured-agent-session-queued-target-commit'
import type { StructuredAgentSessionDeliveryLoopDeps } from './structured-agent-session-delivery-loop-deps'
import type {
  StructuredAgentSessionHostDeps,
  StructuredAgentSessionHostSession
} from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionStopEnding } from '../termination/structured-agent-session-host-stop-event'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'

export function createConversationProviderSwitchDelivery(input: {
  deps: StructuredAgentSessionHostDeps
  sessions: Map<string, StructuredAgentSessionHostSession>
  owesWork: (sessionId: string, id: string) => Promise<boolean>
  stopAgent: (sessionId: string, ending: StructuredAgentSessionStopEnding) => Promise<void>
  clientDelivery: Pick<
    StructuredAgentSessionClientDelivery,
    'subscribers' | 'readStopping' | 'publishGenerationEnded'
  >
}): Pick<StructuredAgentSessionDeliveryLoopDeps, 'prepareTarget' | 'clearProviderHandoff'> {
  return {
    prepareTarget: createQueuedTargetCommit({
      deps: input.deps,
      sessions: input.sessions,
      owesWork: input.owesWork,
      stopAgent: input.stopAgent,
      readStopping: input.clientDelivery.readStopping,
      now: () => input.deps.now?.() ?? Date.now(),
      publish: (sessionId, journal) => input.clientDelivery.subscribers.publish(sessionId, journal),
      publishWorkChanged: input.clientDelivery.publishGenerationEnded,
      clearPromptSuggestion: (sessionId) =>
        input.clientDelivery.subscribers.promptSuggestions.publish(sessionId, null)
    }),
    clearProviderHandoff: async (sessionId, expectedSwitchFence) => {
      await input.deps.store.updateRecord(sessionId, {
        kind: 'clear-provider-handoff',
        expectedSwitchFence,
        now: input.deps.now?.() ?? Date.now()
      })
    }
  }
}
