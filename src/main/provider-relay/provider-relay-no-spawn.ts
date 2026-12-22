import { providerDiagnostic } from '../../shared/agent-session/failures/agent-session-failure'

/** Where a relay launch stopped short of any agent process. */
export type ProviderRelayNoSpawnReason = 'no-control-socket' | 'daemon-pre-spawn-refusal'

const DETAILS: Record<ProviderRelayNoSpawnReason, string> = {
  'no-control-socket':
    'The background service connection closed while this chat was starting, so nothing ran. Send again.',
  'daemon-pre-spawn-refusal':
    "Mio's background service refused this chat's launch before it started anything. Send again."
}

/**
 * A relay launch proven not to have created an agent: its request never left this app, or the
 * daemon refused it before spawning. Only this proof lets a send's start run once more; an
 * unanswered spawn, a write that may have landed or a lost acknowledgement is never this. It is a
 * plain error, not the kept-unreachable refusal: the reservation must settle as processless so the
 * replay may start, and nothing kept is left to reach.
 */
export class ProviderRelayNoSpawnError extends Error {
  readonly providerDiagnostic: ReturnType<typeof providerDiagnostic>

  constructor(
    readonly chatKey: string,
    readonly noSpawnReason: ProviderRelayNoSpawnReason
  ) {
    super('agent_relay_no_spawn')
    this.name = 'ProviderRelayNoSpawnError'
    this.providerDiagnostic = providerDiagnostic(DETAILS[noSpawnReason], 'person')
  }
}
