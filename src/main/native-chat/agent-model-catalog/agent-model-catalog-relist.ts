import { invalidateAgentCliVersionCache } from '../../agent-launch/preflight/agent-cli-version-probe'
import type { AgentModelCatalogStore } from './agent-model-catalog-store'

/** A user's Refresh asks CLI probes afresh and lists the resolved scope again. */
export function relistAgentModelCatalogScope(
  store: AgentModelCatalogStore,
  fingerprint: string | undefined,
  current: () => boolean,
  register: (() => void) | undefined
): void {
  invalidateAgentCliVersionCache()
  if (fingerprint !== undefined && current()) {
    store.relistScope(fingerprint)
    register?.()
  }
}
