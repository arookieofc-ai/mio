import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import { readHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import type {
  StructuredAgentSessionHostDeps,
  StructuredAgentSessionHostSession
} from '../host/structured-agent-session-host-types'

export function createStructuredAgentSessionRetainedWork(input: {
  deps: StructuredAgentSessionHostDeps
  sessions: Map<string, StructuredAgentSessionHostSession>
  clientDelivery: Pick<StructuredAgentSessionClientDelivery, 'readChildWork' | 'childWorkOpen'>
  sessionId: string
  continuingId?: string
}) {
  const { deps, sessions, clientDelivery, sessionId, continuingId } = input
  const workHost = { store: deps.store, sessions }
  return {
    currentWork: () =>
      readHostStructuredAgentSessionWork(workHost, sessionId, { kind: 'child-work' }),
    childWork: () => clientDelivery.readChildWork(sessionId),
    childWorkOpen: () => clientDelivery.childWorkOpen(sessionId),
    nonAgentChildWorkOpen: () => clientDelivery.childWorkOpen(sessionId, 'non-agent'),
    hasOpenDispatch: () => {
      const record = deps.store.getConversation(sessionId)
      return record !== null && deps.hasOpenDispatch?.(record) === true
    },
    providerHoldsDispatch: () =>
      deps.adapter.holdsDispatch?.(sessionId) === true ||
      [...(sessions.get(sessionId)?.child?.heldSends?.() ?? [])].some((id) => id !== continuingId)
  }
}
