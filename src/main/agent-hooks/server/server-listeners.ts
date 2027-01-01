import { cliWriterExecutionMatcher, type CliWriterExecutionMatches } from './cli-writer-observation'
import type {
  AgentStatusClearIpcPayload,
  AgentStatusIpcPayload
} from '../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { ClaudeStatusLineRateLimits } from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import type { HookListenerState } from '../../../shared/agent-hook-listener/listener-state'
import type {
  AgentHookStatusChangeEntry,
  AgentHookStatusFreshnessObservation,
  EnrichedAgentHookEventPayload
} from './server-types'
import { toAgentStatusIpcPayload } from './server-status-identity'
import { combinedAgentStatusEntries } from './combined-agent-status-entries'
import { PaneTimers } from './program-status/pane-timers'
import { ProgramStatusFacetStore } from './program-status/facet-store'
import { AgentHookServerAgentIdentities } from './server-agent-identities'
import { publishedMioSessionId } from '../identity/pane-agent-identities'

export abstract class AgentHookServerListeners extends AgentHookServerAgentIdentities {
  protected statusChangeNotificationVersion = 0
  protected cliWriterExecutionMatches: CliWriterExecutionMatches | null = null

  setCliWriterExecutionMatcher(...args: Parameters<typeof cliWriterExecutionMatcher>): void {
    this.cliWriterExecutionMatches = cliWriterExecutionMatcher(...args)
  }
  protected readonly programStatusFacets = new ProgramStatusFacetStore()
  /** Retry yielded OSC 7501 reports when hook precedence expires; programs may not resend. */
  protected readonly hookSilenceRechecks = new PaneTimers()
  /** Coalesce facet-only ticks that arrive at PTY chunk rate. */
  protected readonly programStatusFacetRepublishes = new PaneTimers()

  setStartupPromptClaimListener(
    listener: (body: unknown) => boolean | 'pending',
    clear: () => void
  ): void {
    this.onStartupPromptClaim = listener
    this.clearStartupPromptClaims = clear
  }

  protected emitEnrichedStatus(row: EnrichedAgentHookEventPayload): void {
    const enriched = this.programStatusFacets.stitch(row)
    for (const listener of this.enrichedStatusListeners) {
      try {
        listener(enriched)
      } catch (err) {
        console.error('[agent-hooks] enriched status listener threw', err)
      }
    }
  }

  _resetCanonicalStatusForTests(): void {
    this.resetCanonicalStatus()
  }

  protected override resetCanonicalStatus(): void {
    super.resetCanonicalStatus()
    this.statusQueryIndex = null
    this.agentIdentities.dropCanonical()
  }

  /** `withAgentIds` false: an internal notification that outputs no ID does no ID work. */
  private combinedStatusEntries(
    paneKey?: string,
    withAgentIds = true
  ): EnrichedAgentHookEventPayload[] {
    return combinedAgentStatusEntries(
      {
        state: this.state,
        programStatusFacets: this.programStatusFacets,
        ...(withAgentIds
          ? { canonicalIdentity: (key: string) => this.agentIdentities.canonicalIdentity(key) }
          : {}),
        canonicalStatusStore: this.canonicalStatusStore,
        canonicalSubjectsByPane: this.canonicalSubjectsByPane,
        canonicalListingOrder: this.canonicalListingOrder
      },
      paneKey
    )
  }

  // Claude statusline carries usage windows for RateLimitService, not agent status.
  setClaudeStatusLineListener(
    listener: ((event: ClaudeStatusLineRateLimits) => void) | null
  ): void {
    this.onClaudeStatusLine = listener
  }

  subscribeStatusChanges(listener: (statuses: AgentHookStatusChangeEntry[]) => void): () => void {
    this.statusChangeListeners.add(listener)
    return () => {
      this.statusChangeListeners.delete(listener)
    }
  }

  /** Accepted duplicate evidence renews leases without becoming a semantic row mutation. */
  subscribeStatusFreshness(
    listener: (status: AgentHookStatusFreshnessObservation) => void
  ): () => void {
    this.statusFreshnessListeners.add(listener)
    return () => {
      this.statusFreshnessListeners.delete(listener)
    }
  }

  protected emitStatusFreshnessObservation(status: AgentHookStatusFreshnessObservation): void {
    for (const listener of this.statusFreshnessListeners) {
      try {
        listener(status)
      } catch (err) {
        console.error('[agent-hooks] status-freshness listener threw', err)
      }
    }
  }

  /** Enriched changes only; no replay. */
  subscribeEnrichedStatus(listener: (payload: EnrichedAgentHookEventPayload) => void): () => void {
    this.enrichedStatusListeners.add(listener)
    return () => {
      this.enrichedStatusListeners.delete(listener)
    }
  }

  /** Replay is durable evidence from a prior runtime, not a live observation. */
  protected withdrawReplayObservation(paneKey: string): void {
    if (this.runtimeObservedStatusPaneKeys.delete(paneKey)) {
      this.notifyStatusChangeListeners()
    }
  }

  /** Survives window teardown and works under headless serve. */
  subscribePaneStatusClear(listener: (clear: AgentStatusClearIpcPayload) => void): () => void {
    this.paneStatusClearListeners.add(listener)
    return () => {
      this.paneStatusClearListeners.delete(listener)
    }
  }

  protected emitPaneStatusCleared(clear: AgentStatusClearIpcPayload): void {
    for (const listener of this.paneStatusClearListeners) {
      // One throwing subscriber must not interrupt teardown for the others.
      try {
        listener(clear)
      } catch (err) {
        console.error('[agent-hooks] pane-status-clear listener threw', err)
      }
    }
  }

  getStatusSnapshot(): AgentStatusIpcPayload[] {
    return this.combinedStatusEntries().map(toAgentStatusIpcPayload)
  }

  getStatusRowsForPaneOrHandle(
    paneKey: string,
    terminalHandle?: string | null
  ): AgentStatusIpcPayload[] {
    const handlePaneKey = terminalHandle
      ? this.paneKeyByTerminalHandle.get(terminalHandle)
      : undefined
    return Array.from(new Set([paneKey, ...(handlePaneKey ? [handlePaneKey] : [])]))
      .flatMap((key) => this.combinedStatusEntries(key))
      .map(toAgentStatusIpcPayload)
  }

  getPublicStatusSnapshotForPane(
    paneKey: string,
    terminalHandle?: string | null
  ): AgentStatusIpcPayload[] {
    return this.getStatusRowsForPaneOrHandle(paneKey, terminalHandle).filter(
      (row) => row.providerSessionOnly !== true
    )
  }

  getStatusSnapshotForPane(paneKey: string): AgentStatusIpcPayload[] {
    const legacy = this.state.lastStatusByPaneKey.get(paneKey)
    if (legacy) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Main admits enriched legacy rows; the shared view declares their base event type.
      const row = legacy as EnrichedAgentHookEventPayload
      return [toAgentStatusIpcPayload(this.programStatusFacets.stitch(row))]
    }
    const rows: AgentStatusIpcPayload[] = []
    for (const [subjectKey, subject] of this.canonicalSubjectsByPane.get(paneKey) ?? []) {
      const status = this.canonicalStatusStore.getParent(subject)?.status
      const identity = status?.structuredHost
        ? undefined
        : this.agentIdentities.canonicalIdentity(subjectKey)
      if (status) {
        const mioSessionId = publishedMioSessionId(identity)
        rows.push(mioSessionId !== undefined ? { ...status, mioSessionId } : status)
      }
    }
    return rows
  }

  /** The lead's full final reply for the finished turn `leadTurnKey` names, when this runtime admitted one. */
  getAcceptedReply(paneKey: string, leadTurnKey: number): string | undefined {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Main admits enriched legacy rows; the shared view declares their base event type.
    const row = this.state.lastStatusByPaneKey.get(paneKey) as
      | EnrichedAgentHookEventPayload
      | undefined
    return row?.acceptedReply?.leadTurnKey === leadTurnKey ? row.acceptedReply.text : undefined
  }

  getStatusChangeSnapshot(): AgentHookStatusChangeEntry[] {
    const statuses: AgentHookStatusChangeEntry[] = []
    for (const enriched of this.combinedStatusEntries(undefined, false)) {
      const paneKey = enriched.paneKey
      if (!enriched.providerSessionOnly) {
        statuses.push({
          paneKey,
          state: enriched.payload.state,
          receivedAt: enriched.receivedAt,
          observedInCurrentRuntime:
            Boolean(enriched.structuredHost) || this.runtimeObservedStatusPaneKeys.has(paneKey)
        })
      }
    }
    return statuses
  }

  protected notifyStatusChangeListeners(): void {
    this.statusChangeNotificationVersion++
    if (this.statusChangeListeners.size === 0) {
      return
    }
    const statuses = this.getStatusChangeSnapshot()
    for (const listener of this.statusChangeListeners) {
      try {
        listener(statuses)
      } catch (err) {
        console.error('[agent-hooks] status-change listener threw', err)
      }
    }
  }

  _getStateForTests(): HookListenerState {
    return this.state
  }
}
