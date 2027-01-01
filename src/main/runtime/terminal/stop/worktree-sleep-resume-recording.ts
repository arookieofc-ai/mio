import type { TerminalIdentityReadContext } from '../query/terminal-identity-read-context'
import { sleepingRecordsEquivalentIgnoringCaptureTime } from '../../../../shared/agent-session/lifecycle/resume/agent-resume-record-equivalence'
import { MioRuntimeWithStopTerminalsForWorktree } from './worktree-terminal-stop'
import { launchStatement } from '../launch/launch-evidence'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import {
  applyWorktreeSleepResumeRecords,
  captureWorktreeSleepResumeRecords,
  type WorktreeSleepResumeRecorder
} from './worktree-sleep-resume-records'
import type { PaneLaunchConfigOf } from './hook-status-resume-records'
import type { RefusedPaneResume } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { agentProviderSessionsEqual } from '../../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'

import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'

export abstract class MioRuntimeWithWorktreeSleepResumeRecording extends MioRuntimeWithStopTerminalsForWorktree {
  /** Capture after earlier resume writes so cleanup sees the saved copy. */
  readSavedResumeSource(
    worktreeId: string,
    paneKey: string,
    /** A capture resolves its workspace's host once for every pane. */
    hostId = this.getWorkspaceSessionHostIdForWorktree(worktreeId)
  ): Promise<SleepingAgentSessionRecord | undefined> {
    return this.inResumeRecordOrder(
      async () =>
        this.store?.getWorkspaceSession?.(hostId)?.sleepingAgentSessionsByPaneKey?.[paneKey]
    )
  }

  /** A confirmed quit retires its saved recovery, which the next coalesced save persists; answers
   *  the record saved when it quit, read through the same host route. */
  retireExitedPaneResume(
    paneKey: string,
    exitedAt: number
  ): SleepingAgentSessionRecord | undefined {
    const worktreeId = this.getTerminalWorktreeIdForPaneKey(paneKey)
    if (!worktreeId) {
      return undefined
    }
    const hostId = this.getWorkspaceSessionHostIdForWorktree(worktreeId)
    this.inResumeRecordOrder(async () => {
      this.store?.retireSleepingAgentSession?.(
        paneKey,
        (saved) => saved.updatedAt <= exitedAt,
        hostId
      )
    }).catch((error) =>
      console.warn('[runtime] could not retire an exited agent resume record', error)
    )
    return this.store?.getWorkspaceSession?.(hostId)?.sleepingAgentSessionsByPaneKey?.[paneKey]
  }

  /** Forgets a pane's saved resume the host refused because a chat is its conversation's home,
   *  as a window does for its own panes; a host with no window has no one else to. */
  async forgetRefusedSavedResume(
    worktreeId: string,
    paneKey: string,
    refused: RefusedPaneResume,
    source?: SleepingAgentSessionRecord
  ): Promise<void> {
    await this.inResumeRecordOrder(() =>
      this.commitWorkspaceSessionEdit(
        this.getWorkspaceSessionHostIdForWorktree(worktreeId),
        (session) => {
          const saved = session.sleepingAgentSessionsByPaneKey?.[paneKey]
          if (
            !source ||
            !refused.expectedSavedRecord ||
            saved?.paneKey !== refused.expectedSavedRecord.paneKey ||
            saved.capturedAt !== refused.expectedSavedRecord.capturedAt ||
            saved.updatedAt !== refused.expectedSavedRecord.updatedAt ||
            saved.connectionId !== source.connectionId ||
            !sleepingRecordsEquivalentIgnoringCaptureTime(saved, source) ||
            saved.agent !== refused.agent ||
            !agentProviderSessionsEqual(
              refused.agent,
              saved.providerSession,
              refused.providerSession
            )
          ) {
            return null
          }
          const { [paneKey]: _refused, ...kept } = session.sleepingAgentSessionsByPaneKey ?? {}
          return { ...session, sleepingAgentSessionsByPaneKey: kept }
        }
      )
    )
  }

  protected readonly sleepResumeRecords: WorktreeSleepResumeRecorder = {
    capture: async (worktreeId, ptyIds) => {
      const paneKeysByPtyId = new Map(
        [...ptyIds].map((ptyId) => [ptyId, this.collectAgentStatusPaneKeysForPty(ptyId)])
      )
      // Settle every pane's exit proof at once, so their process-table reads coalesce.
      const paneKeys = new Set([...paneKeysByPtyId.values()].flatMap((keys) => [...keys]))
      const settle = this.checkHookAgentPresenceFn
      if (settle) {
        await Promise.all([...paneKeys].map((key) => settle(key, 0, { settleForSleep: true })))
      }
      const hostId = this.getWorkspaceSessionHostIdForWorktree(worktreeId)
      return captureWorktreeSleepResumeRecords({
        worktreeId,
        paneKeysByPtyId,
        launchByPtyId: new Map([...ptyIds].map((ptyId) => [ptyId, this.ptysById.get(ptyId)])),
        readRowsForPane: (paneKey) => this.getAgentProviderSessionRowsForPaneFn?.(paneKey) ?? [],
        readSavedRecord: (paneKey) => this.readSavedResumeSource(worktreeId, paneKey, hostId),
        readIdentity: (paneKey, savedRecord) => this.readPaneAgentIdentity(paneKey, savedRecord),
        checkAgentPresence: (paneKey, since) =>
          this.checkHookAgentPresenceFn?.(paneKey, since) ?? Promise.resolve(null),
        capturedAt: Date.now()
      })
    },
    persist: async (worktreeId, capture, stoppedPtyIds) => {
      const commit = (): Promise<void> =>
        this.commitWorkspaceSessionEdit(
          this.getWorkspaceSessionHostIdForWorktree(worktreeId),
          (session) => applyWorktreeSleepResumeRecords(session, capture, stoppedPtyIds)
        )
      try {
        await (MIO_LAYOUT_OWNER_IS_MAIN ? this.inResumeRecordOrder(commit) : commit())
      } catch (error) {
        // Why: the PTYs already stopped; a lost record costs the resume, not the sleep.
        console.error('[runtime] could not record slept agent sessions', { worktreeId, error })
      }
    }
  }
  private resumeRecordWrites: Promise<void> = Promise.resolve()

  protected abstract getPtyRecordForPaneKey(
    paneKey: string,
    context?: TerminalIdentityReadContext
  ): RuntimePtyWorktreeRecord | null

  /** Main's word on the Mio launch running in this pane now; the one check every saved note passes. */
  getLaunchStatementForPaneKey: PaneLaunchConfigOf = (paneKey, agent) =>
    launchStatement(this.getPtyRecordForPaneKey(paneKey), agent)

  /** Runs `write` after every resume record write queued before it. */
  protected inResumeRecordOrder<T>(write: () => Promise<T>): Promise<T> {
    const written = this.resumeRecordWrites.then(write)
    this.resumeRecordWrites = written.then(
      () => {},
      () => {}
    )
    return written
  }
}
