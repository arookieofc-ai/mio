import { AgentHookServerPaneSleep } from './server-pane-sleep'
import type { AgentProcessPresence } from '../../../shared/agent-status/process/agent-process-presence'
import {
  admitLegacyAgentStatus,
  clearPaneCacheState,
  deleteLegacyAgentStatus
} from '../../../shared/agent-hook-listener/listener-state'
import { AGENT_STATUS_2A_CURRENT_PRODUCER_MODE } from '../../../shared/agent-status/transport/agent-status-legacy-adapter'
import {
  ALL_EXECUTION_HOSTS_SCOPE,
  parseExecutionHostId,
  type ExecutionHostScope
} from '../../../shared/execution-host/execution-host'
import { worktreeIdsEqual } from '../../../shared/worktree/id'
import { isLocalHookConnectionId } from '../../../shared/agent-hook-listener/transport/wsl-hook-relay-contract'
import type { EnrichedAgentHookEventPayload } from './server-types'

import { endedPresenceOf } from './agent-exit-evidence'

export type EndedProcessReconciliationOptions = {
  endedPresence?: AgentProcessPresence
  /** The pane's shell is back: a process-less owner ended. 'proven' when the host's process
   *  table found the shell alone, not only a command mark standing. */
  confirmedExit?: boolean | 'proven'
  /** Keep resume identity when the pane survives the agent. */
  preserveResumeIdentity?: boolean
  /** One pane's identity, already read while its row stayed unchanged. */
  known?: { paneKey: string; identity: ReturnType<AgentHookServerCleanup['paneAgentIdentity']> }
}

export abstract class AgentHookServerCleanup extends AgentHookServerPaneSleep {
  /** Resume identity survives teardown without claiming live work. */
  protected toRetainedProviderSessionRow(
    entry: EnrichedAgentHookEventPayload | null | undefined
  ): EnrichedAgentHookEventPayload | null {
    if (
      !entry?.providerSession ||
      !entry.payload.agentType ||
      entry.payload.agentType === 'unknown'
    ) {
      return null
    }
    const { launchToken: _launchToken, paneSleep: _paneSleep, ...resumeIdentity } = entry
    return { ...resumeIdentity, providerSessionOnly: true, retainedForLiveness: true }
  }

  /** Dismiss the row while preserving the live agent's caches; PTY teardown uses clearPaneState. */
  dropStatusEntry(
    paneKey: string,
    /** Structured sessions store resume identity elsewhere and opt out. */
    options?: { preserveResumeIdentity?: boolean }
  ): void {
    const deleted = this.deleteStatusEntry(paneKey, { preserveAuthority: true })
    if (!deleted) {
      return
    }
    const retained =
      options?.preserveResumeIdentity === false ? null : this.toRetainedProviderSessionRow(deleted)
    if (retained) {
      admitLegacyAgentStatus(
        this.state,
        'main-status-cleanup',
        retained,
        AGENT_STATUS_2A_CURRENT_PRODUCER_MODE
      )
    }
    this.commitStatusRowMutation(deleted, retained)
    this.scheduleStatusPersist()
    this.notifyStatusChangeListeners()
  }

  /** Reconcile dead panes whose restored PTYs may never rebuild the spawn-time ptyPaneKey mapping. */
  protected reconcileEndedProcess(
    paneKeys: Iterable<string>,
    options: EndedProcessReconciliationOptions | undefined,
    clearPane: (paneKey: string) => void
  ): { cleared: number; untouched: string[] } {
    const untouched: string[] = []
    let cleared = 0
    for (const paneKey of paneKeys) {
      const resolvedPaneKey = this.resolvePaneKeyAlias(paneKey)
      if (this.preservesStoppingAgent(resolvedPaneKey)) {
        untouched.push(resolvedPaneKey)
        continue
      }
      const previous = this.state.lastStatusByPaneKey.get(resolvedPaneKey) as
        | EnrichedAgentHookEventPayload
        | undefined
      let identity =
        options?.known?.paneKey === resolvedPaneKey ? options.known.identity : undefined
      const identityOf = () =>
        identity === undefined ? (identity = this.paneAgentIdentity(resolvedPaneKey)) : identity
      const endedPresence =
        options?.endedPresence ??
        // A process the presence probe reaches gets its exit from the probe, not a possibly newer
        // row (WSL/SSH have no probe, so their mark stands); a shared server (tmux, OpenCode)
        // outlives the command that finished at the pane's shell.
        (options?.confirmedExit &&
        (!previous?.agentPresence?.process || previous.connectionId !== null) &&
        identityOf()?.executionHost !== 'shared'
          ? previous
            ? endedPresenceOf(previous)
            : { agent: identityOf()?.status.agentType ?? 'unknown', ended: true }
          : undefined)
      const recorded = endedPresence
        ? this.recordPaneAgentExit(paneKey, endedPresence, identityOf()?.status)
        : undefined
      if (!this.hasLiveClaimsForPaneKey(resolvedPaneKey)) {
        untouched.push(resolvedPaneKey)
        continue
      }
      const resumeRow = options?.preserveResumeIdentity
        ? this.toRetainedProviderSessionRow(previous)
        : null
      const retained = resumeRow && recorded ? { ...resumeRow, agentPresence: recorded } : resumeRow
      clearPane(resolvedPaneKey)
      if (retained) {
        admitLegacyAgentStatus(
          this.state,
          'main-status-cleanup',
          retained,
          AGENT_STATUS_2A_CURRENT_PRODUCER_MODE
        )
        this.scheduleStatusPersist()
        this.notifyStatusChangeListeners()
      }
      this.commitStatusRowMutation(previous, retained)
      cleared += 1
    }
    return { cleared, untouched }
  }

  dropStatusEntriesForRemovedWorktree(worktreeId: string, host?: ExecutionHostScope): void {
    const parsed = host === ALL_EXECUTION_HOSTS_SCOPE ? null : parseExecutionHostId(host ?? 'local')
    // Runtime hosts own separate status stores.
    if (host !== ALL_EXECUTION_HOSTS_SCOPE && (!parsed || parsed.kind === 'runtime')) {
      return
    }
    const ownedByRemoved = (claim: { connectionId: string | null; worktreeId?: string }): boolean =>
      Boolean(claim.worktreeId && worktreeIdsEqual(claim.worktreeId, worktreeId)) &&
      (!parsed ||
        (parsed.kind === 'ssh'
          ? claim.connectionId === parsed.targetId
          : isLocalHookConnectionId(claim.connectionId)))
    const paneKeys = new Set<string>()
    for (const claim of [
      ...this.state.lastStatusByPaneKey.values(),
      ...this.persistedAuthorityCommitmentsByPaneKey.values()
    ]) {
      if (ownedByRemoved(claim)) {
        paneKeys.add(claim.paneKey)
      }
    }
    for (const paneKey of paneKeys) {
      const row = this.state.lastStatusByPaneKey.get(paneKey)
      const commitment = this.persistedAuthorityCommitmentsByPaneKey.get(paneKey)
      if (row && ownedByRemoved(row) && commitment && !ownedByRemoved(commitment)) {
        // A tokenless repaint cannot prove a foreign launch exited; retain it behind its token fence.
        const deleted = this.deleteStatusEntry(paneKey, { preserveAuthority: true })
        clearPaneCacheState(this.state, paneKey)
        this.restartedStatusLaunchTokenHashByPaneKey.set(paneKey, {
          hash: commitment.launchTokenHash,
          allowRetainedOwner: true
        })
        this.observations.forget(paneKey)
        this.commitStatusRowMutation(deleted, undefined)
        this.scheduleStatusPersist()
        this.notifyStatusChangeListeners()
        this.emitPaneStatusCleared({ paneKey })
        continue
      }
      const occupant = row ?? commitment
      if (occupant && !ownedByRemoved(occupant)) {
        if (commitment && ownedByRemoved(commitment)) {
          this.persistedAuthorityCommitmentsByPaneKey.delete(paneKey)
          this.hydratedLaunchTokenHashByPaneKey.delete(paneKey)
          this.scheduleStatusPersist()
        }
        continue
      }
      // Fence the pane; another host may still own the same tab ID.
      this.retirePaneAuthority(paneKey)
      if (row) {
        this.emitPaneStatusCleared({ paneKey })
      }
    }
  }

  protected deleteStatusEntry(
    paneKey: string,
    options?: { preserveAuthority?: boolean }
  ): EnrichedAgentHookEventPayload | null {
    const resolvedPaneKey = this.resolvePaneKeyAlias(paneKey)
    const existing = this.state.lastStatusByPaneKey.get(resolvedPaneKey) as
      | EnrichedAgentHookEventPayload
      | undefined
    if (!existing) {
      return this.deleteTmuxSelectedStatus(resolvedPaneKey) ?? null
    }
    deleteLegacyAgentStatus(this.state, resolvedPaneKey)
    this.activeHookTurnCompletedAtByPaneKey.delete(resolvedPaneKey)
    if (!options?.preserveAuthority) {
      this.hydratedLaunchTokenHashByPaneKey.delete(resolvedPaneKey)
      this.persistedAuthorityCommitmentsByPaneKey.delete(resolvedPaneKey)
    }
    this.clearAssistantMessageRetry(resolvedPaneKey)
    this.clearTranscriptPoll(resolvedPaneKey)
    this.runtimeObservedStatusPaneKeys.delete(resolvedPaneKey)
    if (existing.payload.state === 'done') {
      this.promptSentDedupeByPaneKey.delete(resolvedPaneKey)
    }
    return existing
  }
}
