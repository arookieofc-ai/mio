import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import type { StructuredAgentSessionConversationDelivery } from '../delivery/structured-agent-session-host-delivery'
import type { StructuredAgentSessionHostRuntimeState } from '../host/structured-agent-session-host-runtime-state'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import { StructuredAgentSessionUsageLimitContinue } from './structured-agent-session-usage-limit-continue'
import {
  readSavedUsageLimitCut,
  switchFreeIdentity as attemptIdentity,
  type HostUsageLimitCut
} from './structured-agent-session-usage-limit-chain'
import { usageLimitAttributionBindingHolds } from './structured-agent-session-usage-limit-relaunch'
import {
  usageLimitAsleep,
  usageLimitCutDisposition,
  isUsageLimitChatOpen
} from './structured-agent-session-usage-limit-disposition'
import type { AgentSessionStatusSummary } from '../../../../shared/agent-session/agent-session-wire'
import { usageLimitContinueHostCalls } from './structured-agent-session-usage-limit-goal-resume'

export function start(
  context: StructuredAgentSessionMutationContext,
  host: Parameters<typeof usageLimitContinueHostCalls>[0] & {
    conversation: (id: string) => Promise<StructuredAgentSessionHostSession>
    wakeQueuedMessages: (id: string) => void
  },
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
  const { journalDatabase: db } = context.deps
  const emptyCuts = new WeakSet<HostUsageLimitCut>()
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
    async updateMailHold(id, saved, cut, holds, attempts) {
      const { store, usageLimitAutoContinue: auto } = context.deps
      // Settings and cancellation can change after a sweep, even before the next card is claimed.
      const binding = holds.attributionBinding(id)
      const key = attemptIdentity(cut)
      const current = (sweep = false) => {
        const record = store.getRecord(id)
        const live = attempts.get(id)
        const attempt = live?.identity === key ? live : undefined
        // An unconfirmed final send may already have started the continuation.
        const eligible =
          !attempt?.unconfirmed &&
          usageLimitCutDisposition({
            cut,
            turnItemId: cut.turnItemId,
            continuable:
              auto?.isEnabled() !== false && auto?.isSupersededRun?.(id, cut.turnEndedAt) !== true,
            cancel: record?.usageLimitContinueCancel,
            attempt
          }) === 'ended' &&
          record?.location.executionHostId === store.hostId &&
          isUsageLimitChatOpen(store, id) &&
          !usageLimitAsleep(auto, record) &&
          usageLimitAttributionBindingHolds(id, context.deps, binding)
        if (!eligible || cut.resetsAt === undefined) {
          return false
        }
        const now = context.now()
        if (sweep) {
          holds.askForRelaunchRoom(id, cut, now)
        }
        return holds.ready(id, { ...cut, resetsAt: cut.resetsAt }, now)
      }
      try {
        let session = context.sessions.get(id)
        if (!session) {
          if (emptyCuts.has(saved) || !current(true)) {
            return
          }
          const head = await db.readers.point({ sessionId: id, operation: { kind: 'metadata' } })
          if (head.kind !== 'metadata' || head.queueRevision === '') {
            emptyCuts.add(saved)
            return
          }
          if (!isUsageLimitChatOpen(context.deps.store, id)) {
            return
          }
          session = await host.conversation(id)
          if ((await session.journal.queuedMessages.list()).length === 0) {
            emptyCuts.add(saved)
            return
          }
        }
        const queue = session.journal.queuedMessages
        const previous = queue.releasedMailTurn
        queue.mailRelease = current(true) ? { turnItemId: cut.turnItemId, current } : undefined
        if (previous !== queue.mailRelease?.turnItemId) {
          host.wakeQueuedMessages(id)
        }
      } catch (error) {
        context.deps.logger.warn('updating usage-limit mail hold failed', {
          scope: 'usage-limit-continue',
          sessionId: id,
          error
        })
      }
    },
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
