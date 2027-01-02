import { createHash } from 'node:crypto'

import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import type { AgentHookAuthorityEvidence, EnrichedAgentHookEventPayload } from './server-types'
import { AgentHookServerStopTranscriptReply } from './server-stop-transcript-reply'
import { authorityCommitmentsMatch } from './server-persistence-validation'

export abstract class AgentHookServerAuthorityEvidence extends AgentHookServerStopTranscriptReply {
  protected captureHydratedAuthorityCommitments(): void {
    for (const entry of this.state.lastStatusByPaneKey.values()) {
      const evidence = this.toAuthorityEvidence(
        entry as EnrichedAgentHookEventPayload,
        this.hydratedLaunchTokenHashByPaneKey.get(entry.paneKey)
      )
      if (evidence && !this.persistedAuthorityCommitmentsByPaneKey.has(entry.paneKey)) {
        this.persistedAuthorityCommitmentsByPaneKey.set(entry.paneKey, evidence)
      }
    }
    this.hydratedAuthorityCommitments = Object.freeze(
      Array.from(this.persistedAuthorityCommitmentsByPaneKey.values())
    )
  }

  protected recordCurrentAuthorityObservation(payload: AgentHookEventPayload): void {
    const evidence = this.toAuthorityEvidence(payload)
    if (evidence) {
      // Why: the revision feeds the urgent-persist fingerprint; bumping it for an unchanged
      // authority (only observedAt moved) rewrote last-status.json on every hook event.
      this.persistedAuthorityCommitmentsByPaneKey.setIfChanged(
        evidence.paneKey,
        evidence,
        authorityCommitmentsMatch
      )
      this.hydratedLaunchTokenHashByPaneKey.setIfChanged(evidence.paneKey, evidence.launchTokenHash)
    }
  }

  protected toAuthorityEvidence(
    payload: AgentHookEventPayload | EnrichedAgentHookEventPayload,
    launchTokenHashOverride?: string
  ): AgentHookAuthorityEvidence | null {
    const launchToken = payload.launchToken?.trim()
    const launchTokenHash =
      launchTokenHashOverride ??
      (launchToken ? createHash('sha256').update(launchToken).digest('hex') : null)
    if (!launchTokenHash) {
      return null
    }
    return Object.freeze({
      paneKey: payload.paneKey,
      launchTokenHash,
      connectionId: payload.connectionId,
      ...(payload.tabId ? { tabId: payload.tabId } : {}),
      ...(payload.worktreeId ? { worktreeId: payload.worktreeId } : {}),
      observedAt: 'receivedAt' in payload ? payload.receivedAt : Date.now()
    })
  }
}
