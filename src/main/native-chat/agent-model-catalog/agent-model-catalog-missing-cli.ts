import type { AgentModelCatalogStore } from './agent-model-catalog-store'
import { AgentModelCatalogUnavailableError } from './agent-model-catalog-unavailable'

/** Hold a missing CLI for the failure TTL instead of queueing a listing that cannot run. */
export function noteAgentModelCatalogCliMissing(
  store: AgentModelCatalogStore,
  fingerprint: string,
  agent: string
): void {
  if (store.probeDue(fingerprint)) {
    store.probeFailed(
      fingerprint,
      agent,
      new AgentModelCatalogUnavailableError({ reason: 'cliMissing' })
    )
  }
}
