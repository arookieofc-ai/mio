import { scopedCrewChange } from '../../orchestration/crew/crew-changes'
import { RuntimeWorkspaceRepoScanRefresh } from '../../workspaces/catalog/workspace-repo-scan-refresh'
import {
  awaitReattachedTerminalPaint,
  vouchTerminalSpawn
} from '../input/terminal-command-paint-record'
import { getPtyExecutionHost } from '../../../../shared/terminal/pty/lifecycle/terminal-execution-host'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import { cloneAgentSessionOwnerBinding } from '../../../../shared/agent-session/lifecycle/leases/claimed-agent-pty-owner-snapshot'
import { advertisedUrlWatcher } from '../../../ports/advertised-url-watcher'
import { maxTimestamp } from '../../workspaces/process-listing/runtime-worktree-status-projection'
import type { RuntimeSyncedLeaf } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { isTerminalLeafId, makePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { inferWorktreeIdFromPtyId } from '../../workspaces/catalog/runtime-worktree-path-identity'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import {
  mainDecidesLeafLiveness,
  mainPaneRecordFacts,
  noteMainPaneRecordChange,
  withoutPaneClaim
} from '../surface/main-terminal-surfaces'
import {
  recordPtySurfaceClaim,
  SURFACE_CLAIM_WITHOUT_STANDING
} from '../surface/pty-recorded-surface-topology'
import { followExportedPaneKeys } from './exported-pane-key-follow'
import { freshPtyWorktreeRecord, type PtyWorktreeRecordSeed } from './fresh-pty-worktree-record'

export abstract class MioRuntimeWithRecordPtyWorktree extends RuntimeWorkspaceRepoScanRefresh {
  /** Switch-on, a pane main owns is no proof its terminal runs: its record decides (L80). */
  protected mainDecidesLiveness(worktreeId: string): boolean {
    return mainDecidesLeafLiveness(this, worktreeId)
  }

  /** An inventory's connection verdict; main's panes that bind the terminal re-compose. */
  protected setPtyConnected(pty: RuntimePtyWorktreeRecord, connected: boolean): void {
    const prior = mainPaneRecordFacts(pty)
    this.terminalIdentity.setPtyConnected(pty, connected)
    pty.disconnectedAt = connected ? null : (pty.disconnectedAt ?? Date.now())
    if (!prior?.connected && connected) {
      this.onPtyConnectedLive(pty.ptyId)
    }
    if (MIO_LAYOUT_OWNER_IS_MAIN) {
      noteMainPaneRecordChange(this, prior, pty)
    }
  }

  protected abstract nextTitleObservationSequence(): number

  protected abstract setPtyManagementTitleFromObservedTitle(
    pty: RuntimePtyWorktreeRecord,
    title: string | null | undefined,
    observedAt: number
  ): void

  protected abstract invalidatePtyIncarnationHandle(ptyId: string): void

  /** Date changed inventory titles once so reconciliation cannot masquerade as new shell evidence. */
  protected recordPtyWorktree(
    ptyId: string,
    worktreeId: string,
    state: PtyWorktreeRecordSeed = {}
  ): RuntimePtyWorktreeRecord {
    // Switch point: main's layout is the one answer to a terminal's pane, so no claim is copied.
    const prior = MIO_LAYOUT_OWNER_IS_MAIN ? mainPaneRecordFacts(this.ptysById.get(ptyId)) : null
    if (MIO_LAYOUT_OWNER_IS_MAIN) {
      state = withoutPaneClaim(state)
    }
    let pty = this.ptysById.get(ptyId)
    const previousTitle = pty?.title
    if (!pty) {
      const titleObservedAt = state.title ? this.nextTitleObservationSequence() : null
      const fresh = freshPtyWorktreeRecord({
        ptyId,
        worktreeId,
        seed: state,
        titleObservedAt,
        graphSequence: this.graphSequence,
        currentWslDistro: this.wslDistroByPtyId.get(ptyId)
      })
      pty = fresh.record
      if (state.title) {
        this.setPtyManagementTitleFromObservedTitle(pty, state.title, titleObservedAt ?? 0)
      }
      pty = this.terminalIdentity.createPty(pty)
      if (fresh.wslDistro) {
        this.wslDistroByPtyId.set(ptyId, fresh.wslDistro)
      } else if (fresh.connectionId !== null) {
        // Restored SSH ids can collide with local parser state; establish connection ownership before parsing bytes.
        this.wslDistroByPtyId.delete(ptyId)
      }
      // Restored/discovered PTYs bypass registerPty, so bind URL enrichment here.
      advertisedUrlWatcher.bindPty(ptyId, worktreeId)
      if (pty.connected) {
        this.onPtyConnectedLive(ptyId)
      }
      if (prior !== null) {
        noteMainPaneRecordChange(this, prior, pty)
      }
      return pty
    }

    this.terminalIdentity.setPtyWorktree(pty, worktreeId, state.worktreeInferredFromCwd === true)
    if (
      state.incarnationId !== undefined &&
      pty.incarnationId !== null &&
      state.incarnationId !== pty.incarnationId
    ) {
      pty.agentSessionOwners = []
    }
    // A reused id's new process must not settle exit waits with the old process's code.
    if (
      MIO_LAYOUT_OWNER_IS_MAIN &&
      state.incarnationId &&
      state.incarnationId !== pty.incarnationId
    ) {
      pty.lastExitCode = null
      pty.lastExitCause = null
    }
    if (state.incarnationId !== undefined) {
      if (pty.incarnationId && state.incarnationId && pty.incarnationId !== state.incarnationId) {
        this.invalidatePtyIncarnationHandle(ptyId)
        this.terminalWaiters.rejectPty(ptyId, 'terminal_handle_stale')
        this.retirePredecessorPtyExitEvidence(pty)
      }
      this.terminalIdentity.setPtyIncarnationId(pty, state.incarnationId)
    }
    if (state.agentSessionOwners !== undefined) {
      pty.agentSessionOwners = state.agentSessionOwners.map(cloneAgentSessionOwnerBinding)
    }
    if (state.connectionId !== undefined) {
      this.terminalIdentity.setPtyConnectionId(pty, state.connectionId)
      if (state.connectionId !== null) {
        this.terminalIdentity.setPtyWslDistro(pty, null)
        this.wslDistroByPtyId.delete(ptyId)
      }
    }
    if (state.runtimeSessionOwned !== undefined) {
      pty.runtimeSessionOwned = state.runtimeSessionOwned
    }
    if (state.isWsl !== undefined) {
      this.terminalIdentity.setPtyIsWsl(pty, state.isWsl)
    }
    if (state.wslDistro !== undefined) {
      this.terminalIdentity.setPtyWslDistro(pty, state.wslDistro)
      if (state.wslDistro) {
        this.wslDistroByPtyId.set(ptyId, state.wslDistro)
      } else {
        this.wslDistroByPtyId.delete(ptyId)
      }
    }
    if (state.tabId !== undefined) {
      this.terminalIdentity.setPtyTabId(pty, state.tabId)
    }
    if (state.paneKey !== undefined) {
      // Persisted replay cannot gain graph standing and resurrect a dropped pane (#18191).
      recordPtySurfaceClaim(
        this.terminalIdentity,
        pty,
        state.paneKey,
        state.surfaceRecordedAtGraphSequence ?? SURFACE_CLAIM_WITHOUT_STANDING
      )
    }
    if (state.spawnPaneKey !== undefined) {
      pty.spawnPaneKey = state.spawnPaneKey
    }
    if (state.connected !== undefined) {
      this.terminalIdentity.setPtyConnected(pty, state.connected)
      pty.disconnectedAt = state.connected ? null : (pty.disconnectedAt ?? Date.now())
    }
    if (state.lastOutputAt !== undefined) {
      pty.lastOutputAt = maxTimestamp(pty.lastOutputAt, state.lastOutputAt)
    }
    if (state.preview !== undefined && state.preview.length > 0) {
      pty.preview = state.preview
    }
    if (
      state.title !== undefined &&
      state.title !== null &&
      state.title.length > 0 &&
      state.title !== pty.title
    ) {
      const observedAt = this.nextTitleObservationSequence()
      pty.title = state.title
      pty.titleUpdatedAt = observedAt
      pty.titleObservedAtEpochMs = Date.now()
      this.setPtyManagementTitleFromObservedTitle(pty, state.title, observedAt)
    }
    // Bind URL enrichment at the common worktree-resolution point, including restore and controller discovery.
    advertisedUrlWatcher.bindPty(ptyId, worktreeId)
    if (!prior?.connected && pty.connected) {
      this.onPtyConnectedLive(ptyId)
    }
    if (prior !== null) {
      noteMainPaneRecordChange(this, prior, pty)
    }
    if (previousTitle !== pty.title) {
      // Agent CLIs retitle about once a second; only a crew showing this pane rereads names.
      this.crewChanges.notify(
        pty.paneKey
          ? scopedCrewChange(['names'], { paneKeys: new Set([pty.paneKey]) })
          : new Set(['names'])
      )
    }
    return pty
  }

  /** Moves agent status keyed by a re-homed terminal's exported pane key to the pane it is in. */
  protected followExportedPaneKeys(): void {
    followExportedPaneKeys(this.ptysById.values(), (pty) => this.paneOfPty(pty).paneKey)
  }

  protected makeRuntimePaneKey(
    leaf: Pick<RuntimeSyncedLeaf, 'tabId' | 'leafId' | 'paneRuntimeId'>
  ): string {
    return isTerminalLeafId(leaf.leafId)
      ? makePaneKey(leaf.tabId, leaf.leafId)
      : `${leaf.tabId}:${leaf.paneRuntimeId}`
  }

  /** A reattached live process may print nothing; its silence is observed quiet from the first attach of this generation. */
  startReattachedOutputClock(
    ptyId: string,
    attached?: { pid?: number | null; incarnationId?: string }
  ): void {
    const pty = this.getOrCreatePtyWorktreeRecord(ptyId)
    if (pty && pty.lastOutputAt === null) {
      pty.outputObservedSince ??= Date.now()
    }
    // Why from the attach reply: discovery may never list this session (no refresh at reattach, or
    // another owner's failed inventory), and an old owner's rest-title read needs its root.
    if (pty && attached?.pid && attached.pid > 0 && getPtyExecutionHost(ptyId) === null) {
      pty.adoptedRootProcess = {
        incarnationId: attached.incarnationId ?? pty.incarnationId,
        pid: attached.pid
      }
    }
    awaitReattachedTerminalPaint(pty, Date.now())
  }

  /** Main saw this process start, so no later reattach of it this run hides a command start. */
  vouchSpawnedTerminal(ptyId: string): void {
    vouchTerminalSpawn(this.getOrCreatePtyWorktreeRecord(ptyId))
  }

  protected getOrCreatePtyWorktreeRecord(ptyId: string): RuntimePtyWorktreeRecord | null {
    const existing = this.ptysById.get(ptyId)
    if (existing) {
      return existing
    }
    const inferredWorktreeId = inferWorktreeIdFromPtyId(ptyId)
    if (!inferredWorktreeId) {
      return null
    }
    // Worktree-prefixed daemon ids preserve mobile summaries across graph gaps/reloads.
    return this.recordPtyWorktree(ptyId, inferredWorktreeId)
  }
}
