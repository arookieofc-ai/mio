import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import type { StructuredAgentSessionConversationDelivery } from '../delivery/structured-agent-session-host-delivery'
import type { StructuredAgentSessionHostRuntimeState } from '../host/structured-agent-session-host-runtime-state'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import { StructuredAgentSessionUsageLimitContinue } from './structured-agent-session-usage-limit-continue'
import {
  readSavedUsageLimitCut,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import { isUsageLimitChatOpen } from './structured-agent-session-usage-limit-disposition'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import { usageLimitContinueHostCalls } from './structured-agent-session-usage-limit-goal-resume'

export function start(
  context: StructuredAgentSessionMutationContext,
  host: Parameters<typeof usageLimitContinueHostCalls>[0],
  {
    clientDelivery,
    conversationDelivery,
    runtimeState
  }: {
    clientDelivery: Pick<
      StructuredAgentSessionClientDelivery,
      'publishStatus' | 'readUsageLimitCut'
    >
    conversationDelivery: Pick<StructuredAgentSessionConversationDelivery, 'hasPendingWake'>
    runtimeState: Pick<
      StructuredAgentSessionHostRuntimeState,
      'hasDeliveryWork' | 'hasPendingIngress'
    >
  }
): StructuredAgentSessionUsageLimitContinue {
  const limit = new StructuredAgentSessionUsageLimitContinue({
    host: context.deps,
    sessions: context.sessions,
    readLoadedCut: clientDelivery.readUsageLimitCut,
    readSavedCut: (id) => readSavedUsageLimitCut(context.deps.journalDatabase, id),
    serialize: context.serialize,
    ...usageLimitContinueHostCalls(host, context.now),
    publish: clientDelivery.publishStatus,
    agentBusy: (id) => {
      const child = context.sessions.get(id)?.child
      return (
        conversationDelivery.hasPendingWake(id) ||
        runtimeState.hasDeliveryWork(id) ||
        runtimeState.hasPendingIngress(id) ||
        (child != null &&
          (child.phase === 'starting' ||
            context.childWorkOpen(id) ||
            context.deps.journalDatabase.isSessionActive(id)))
      )
    },
    hasLiveAgent: (id) => context.sessions.get(id)?.child != null,
    now: context.now
  })
  limit.start()
  return limit
}

/** A reopened chat re-reads its cut from the loaded journal. */
export function opened(
  limit: Pick<StructuredAgentSessionUsageLimitContinue, 'forget'> | undefined,
  queued: { onOpened: (id: string) => void },
  id: string
): void {
  limit?.forget(id)
  queued.onOpened(id)
}

/** What the status feed says of a cut: a republish of a chat that isn't open (a bot's replaced Home
 *  Chat, loaded again to move its queue) carries no usage-limit stop; reopened, it says its state. */
export function published(
  host: Pick<StructuredAgentSessionHost, 'deps'> & {
    usageLimitContinue?: Pick<StructuredAgentSessionUsageLimitContinue, 'readState'>
  },
  id: string,
  cut: HostUsageLimitCut | null
): AgentSessionStatusSummary['usageLimitContinue'] {
  return cut && isUsageLimitChatOpen(host.deps.store, id)
    ? host.usageLimitContinue?.readState(id, cut)
    : undefined
}
