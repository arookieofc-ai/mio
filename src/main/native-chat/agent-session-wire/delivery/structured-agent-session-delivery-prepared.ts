import type { StructuredAgentSessionProviderChildIdentity } from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionStartClaim } from '../startup/structured-agent-session-agent-start'
import type { StructuredAgentSessionStartReadiness } from '../startup/structured-agent-session-start-readiness'

export type StructuredAgentSessionDeliveryPrepared =
  | 'stop'
  | 'continue'
  | { lookup: Promise<void> }
  | { start: StructuredAgentSessionStartClaim }
  | {
      ok: true
      awaited: StructuredAgentSessionProviderChildIdentity
      clientMessageId: string
      readiness: StructuredAgentSessionStartReadiness | null
      before: Promise<void>
    }
