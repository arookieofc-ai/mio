import type {
  AgentSessionMutationEnvelope,
  AgentSessionMutationResult
} from '../../../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'
import type { MutationPlan } from '../operations/structured-agent-session-mutation-plans'
import {
  mutateStructuredAgentSession,
  type StructuredAgentSessionMutationContext
} from '../operations/structured-agent-session-mutation-context'
import { refusingNewerMioJournal } from '../../agent-session-journal/replay/journal-open-failure'
import { openForWrite } from '../operations/structured-agent-session-send-preparation'

export function mutateQueued<TValue>(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  envelope: AgentSessionMutationEnvelope,
  plan: MutationPlan<TValue>
): Promise<AgentSessionMutationResult<TValue>> {
  return mutateStructuredAgentSession(
    context,
    caller,
    envelope,
    { ...plan, run: (ctx) => refusingNewerMioJournal(plan.run(ctx)) },
    openForWrite(context, envelope)
  )
}
