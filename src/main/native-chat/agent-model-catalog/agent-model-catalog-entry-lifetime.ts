import {
  EXPIRING_AGENT_MODEL_LISTING_TTL_MS,
  expiresAgentModelListing,
  independentAgentModelCatalog,
  usesModelSpecificAcpEfforts
} from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { trimBoundedCollection } from '../../../shared/collections/bounded-collection'
import { seenAgentModelRows, seenRowsTiebreak, withSeenRows } from './agent-model-catalog-seen-rows'
import type { AgentModelCatalogFailures } from './agent-model-catalog-failures'
import type { AgentModelCatalogPersistence } from './agent-model-catalog-persistence'
import type { createAgentModelEffortDiscovery } from './agent-model-catalog-effort-discovery'
import {
  agentModelCatalogEntryWithSuccess,
  agentModelCatalogListingKey,
  type AgentModelCatalogEntry,
  type AgentModelCatalogSuccess,
  type AgentModelCatalogSource
} from './agent-model-catalog-entry'

export function agentModelCatalogEntryIsStale(
  entry: AgentModelCatalogEntry,
  due: boolean,
  now: number
): boolean {
  return (
    due ||
    !entry.discovered ||
    (expiresAgentModelListing(entry.agent) &&
      now >= entry.fetchedAt + EXPIRING_AGENT_MODEL_LISTING_TTL_MS) ||
    now >= (entry.seen?.relistAfter ?? Infinity)
  )
}

export function recordAgentModelCatalogPartialAttempt(
  attempts: Map<string, { agent: string; at: number }>,
  key: string,
  agent: string,
  now: number,
  cap: number
): void {
  attempts.set(key, { agent, at: now })
  trimBoundedCollection(attempts, cap)
}

export function agentModelEffortProbeDue(
  entry: AgentModelCatalogEntry | undefined,
  attempts: Map<string, { agent: string; at: number }>,
  model: string | undefined
): boolean {
  if (!model || !entry || !usesModelSpecificAcpEfforts(entry.agent)) {
    return false
  }
  return (
    entry.models.some((row) => row.id === model && row.effortsKnown === false) &&
    !attempts.has(JSON.stringify([entry.fingerprint, model]))
  )
}

export function evictAgentModelCatalogEntries(
  entries: Map<string, AgentModelCatalogEntry>,
  dueEntries: Set<string>,
  partialAttempts: Map<string, { agent: string; at: number }>,
  cap: number,
  retiredObservations: Set<string>
): void {
  for (const key of entries.keys()) {
    if (entries.size <= cap) {
      return
    }
    entries.delete(key)
    dueEntries.delete(key)
    partialAttempts.delete(key)
    retiredObservations.delete(key)
  }
}

export function retireAgentModelCatalogObservations(
  entries: ReadonlyMap<string, AgentModelCatalogEntry>,
  dueEntries: Set<string>,
  retiredObservations: Set<string>,
  partialAttempts: Map<string, { agent: string; at: number }>,
  agent: string
): void {
  for (const entry of entries.values()) {
    if (entry.agent === agent) {
      dueEntries.add(entry.fingerprint)
      retiredObservations.add(entry.fingerprint)
    }
  }
  for (const [key, attempt] of partialAttempts) {
    if (attempt.agent === agent) {
      partialAttempts.delete(key)
    }
  }
}

export function agentModelCatalogLaunchAgents(
  revisions: ReadonlyMap<string, number>,
  entries: ReadonlyMap<string, AgentModelCatalogEntry>
): Set<string> {
  return new Set([...revisions.keys(), ...[...entries.values()].map((entry) => entry.agent)])
}

export function createAgentModelCatalogEntryFactory(
  entries: ReadonlyMap<string, AgentModelCatalogEntry>,
  retiredObservations: ReadonlySet<string>,
  now: () => number
) {
  return (
    fingerprint: string,
    agent: string,
    success: AgentModelCatalogSuccess,
    source: AgentModelCatalogSource
  ) => {
    const previous = retiredObservations.has(fingerprint) ? undefined : entries.get(fingerprint)
    // A later write is newer even within one millisecond, so an equally long probe replaces a chat's.
    const clock = now()
    const at = Math.max(clock, seenRowsTiebreak(agent, previous))
    return withSeenRows(
      agentModelCatalogEntryWithSuccess(previous, { agent, fingerprint }, success, source, at),
      // The retry is 5 minutes of the clock, whatever order the listings were stamped in.
      seenAgentModelRows(agent, previous?.seen, success.models, source, clock)
    )
  }
}

type AgentModelCatalogSuccessState = {
  entries: Map<string, AgentModelCatalogEntry>
  retiredObservations: Set<string>
  dueEntries: Set<string>
  failures: AgentModelCatalogFailures
  efforts: ReturnType<typeof createAgentModelEffortDiscovery>
  entryFromSuccess: ReturnType<typeof createAgentModelCatalogEntryFactory>
  persistence: AgentModelCatalogPersistence | null
  evict: () => void
}

function recordOfflineFallback(
  state: AgentModelCatalogSuccessState,
  fingerprint: string,
  agent: string,
  success: AgentModelCatalogSuccess
): void {
  state.dueEntries.add(fingerprint)
  state.failures.offlineFallback(fingerprint, agent, success.unavailable)
}

/** Live listings cannot clear discovery failures or account-unavailability verdicts. */
function settleAgentModelDiscovery(
  state: AgentModelCatalogSuccessState,
  fingerprint: string,
  agent: string,
  success: AgentModelCatalogSuccess,
  settled: boolean,
  accountKnown: boolean,
  offlineFallback: boolean
): void {
  if (offlineFallback) {
    if (settled) {
      recordOfflineFallback(state, fingerprint, agent, success)
    }
  } else {
    if (settled) {
      state.dueEntries.delete(fingerprint)
    }
    if (accountKnown || success.unavailable) {
      state.failures.listed(fingerprint, agent, success.origin, success.unavailable)
    }
  }
  if (settled && independentAgentModelCatalog(agent)) {
    state.efforts.catalogAttempted(fingerprint, agent, offlineFallback || success.complete === true)
  }
}

function writeAgentModelCatalogSuccess(
  state: AgentModelCatalogSuccessState,
  fingerprint: string,
  agent: string,
  success: AgentModelCatalogSuccess,
  source: AgentModelCatalogSource,
  settled = true,
  accountKnown = settled,
  unchanged = false
): AgentModelCatalogEntry | null {
  const previous = state.entries.get(fingerprint)
  const standing = state.retiredObservations.has(fingerprint) ? undefined : previous
  const independent = independentAgentModelCatalog(agent)
  const fallback = source === 'discovery' && success.offlineFallback === true
  const keepStanding =
    fallback &&
    standing !== undefined &&
    (!independent || !settled || standing.discovered?.complete === true)
  if (keepStanding) {
    settleAgentModelDiscovery(state, fingerprint, agent, success, settled, accountKnown, true)
    return null
  }
  const entry =
    (unchanged ? standing : undefined) ??
    state.entryFromSuccess(fingerprint, agent, success, source)
  if (!entry) {
    if (settled && source === 'discovery' && independent) {
      state.failures.probeFailed(fingerprint, agent, new Error('agent listed no models'))
    }
    return null
  }
  state.retiredObservations.delete(fingerprint)
  state.entries.delete(fingerprint)
  state.entries.set(fingerprint, entry)
  if (source === 'discovery') {
    settleAgentModelDiscovery(state, fingerprint, agent, success, settled, accountKnown, fallback)
  }
  state.evict()
  // Unchanged per-turn listings need no disk write.
  if (
    previous !== entry &&
    (!previous || agentModelCatalogListingKey(previous) !== agentModelCatalogListingKey(entry))
  ) {
    state.persistence?.save(() => [...state.entries.values()])
  }
  return entry
}

export function createAgentModelCatalogSuccessWriter(
  readState: () => Parameters<typeof writeAgentModelCatalogSuccess>[0]
) {
  return (
    fingerprint: string,
    agent: string,
    success: AgentModelCatalogSuccess,
    source: AgentModelCatalogSource,
    settled = true,
    accountKnown = settled,
    unchanged = false
  ) =>
    writeAgentModelCatalogSuccess(
      readState(),
      fingerprint,
      agent,
      success,
      source,
      settled,
      accountKnown,
      unchanged
    )
}
