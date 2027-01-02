import { randomUUID } from 'node:crypto'
import { observePtyForeground } from '../../pty/process-retirement/pty-master-foreground-observation'
import type { IPtyProvider, PtySpawnOptions } from '../pty/provider-contract'
import type { PtyProcessInfo } from '../pty/process-info'
import type { PtySpawnResult } from '../pty/spawn-result'
import {
  WRITE_ACCEPTED,
  writeRefused,
  type WriteSettlement
} from '../../../shared/terminal/pty/lifecycle/pty-write-settlement'
import {
  confirmLocalPtyForegroundProcess,
  confirmLocalPtyShellForeground,
  getLocalPtyForegroundProcess,
  hasLocalPtyChildProcesses,
  inspectLocalPtyChildProcesses
} from './local-pty-foreground-inspection'
import type { LocalPtyProviderOptions } from './local-pty-provider-types'
import {
  steadyPollJudgesByJobMembership,
  type PtyProcessInspectionOptions
} from '../pty/process-inspection'
import type { TerminalProcessInspection as PtyProcessInspection } from '../../../shared/terminal/pty/lifecycle/terminal-process-inspection'
import { setPtyOwnerHostColors } from '../../../shared/terminal/pty/ingress/pty-owner-color-query-colors'
import {
  advanceLoadGeneration,
  ptyProcesses,
  ptyIncarnations,
  ptyWslDistroById
} from './local-pty-provider-state'
import {
  clearLocalPtyBuffer,
  closeLocalPtyStartupQueryAuthority,
  getDefaultLocalPtyShell,
  getLocalPtyAppliedSize,
  getLocalPtyCwd,
  getLocalPtyProcess,
  getLocalPtyProfiles,
  listLocalPtyProcesses,
  onLocalPtyData,
  onLocalPtyExit,
  pauseLocalPtyProducer,
  resizeLocalPty,
  resumeLocalPtyProducer,
  sendLocalPtySignal,
  writeLocalPty
} from './local-pty-session-operations'
import { spawnLocalPty } from './local-pty-spawn'
import { killAllLocalPtys, killOrphanedLocalPtys, shutdownLocalPty } from './local-pty-termination'

export class LocalPtyProvider implements IPtyProvider {
  private readonly foregroundAuthority = randomUUID()
  private foregroundEpoch = 0
  private opts: LocalPtyProviderOptions

  constructor(opts: LocalPtyProviderOptions = {}) {
    this.opts = opts
  }

  /** Reconfigure the provider with new hooks (e.g. after window re-creation). */
  configure(opts: LocalPtyProviderOptions): void {
    this.opts = opts
  }

  spawn(args: PtySpawnOptions): Promise<PtySpawnResult> {
    return spawnLocalPty(args, () => this.opts)
  }

  // Local PTYs are always attached -- no-op. Remote providers use this to resubscribe.
  async attach(_id: string): Promise<void> {}
  hasPty(id: string): boolean {
    return ptyProcesses.has(id)
  }
  getPtyAvailability = (id: string): boolean => this.hasPty(id)

  write = writeLocalPty

  // In-process node-pty owns the write endpoint; its synchronous answer settles delivery.
  writeWithSettlement(id: string, data: string): WriteSettlement {
    return writeLocalPty(id, data) ? WRITE_ACCEPTED : writeRefused('provider_refused_write')
  }
  resize = resizeLocalPty
  pauseProducer = pauseLocalPtyProducer
  resumeProducer = resumeLocalPtyProducer
  getAppliedSize = getLocalPtyAppliedSize
  shutdown = shutdownLocalPty
  sendSignal = sendLocalPtySignal
  getCwd = getLocalPtyCwd
  async getInitialCwd(_id: string): Promise<string> {
    return ''
  }
  clearBuffer = clearLocalPtyBuffer
  // A direct PTY keeps no terminal model of its own.
  async resetInputModes(_id: string): Promise<void> {}
  closeStartupQueryAuthority = closeLocalPtyStartupQueryAuthority
  setColorQueryReplyColors = setPtyOwnerHostColors
  acknowledgeDataEvent(_id: string, _charCount: number): void {
    /* no flow control for local */
  }

  hasChildProcesses = hasLocalPtyChildProcesses

  supportsForegroundObservation(_id: string): boolean {
    return true
  }

  async inspectProcess(
    id: string,
    options?: PtyProcessInspectionOptions
  ): Promise<PtyProcessInspection> {
    const proc = ptyProcesses.get(id)
    const incarnation = ptyIncarnations.get(id)
    if (
      !proc ||
      !incarnation ||
      (options?.expectedIncarnationId && options.expectedIncarnationId !== incarnation)
    ) {
      return {
        foregroundProcess: null,
        hasChildProcesses: true,
        childProcessEvidence: 'unverifiable'
      }
    }
    if (options?.foregroundOnly === true) {
      const requestedAt = Date.now()
      const sample = await observePtyForeground(
        proc,
        () => ptyProcesses.get(id) === proc && ptyIncarnations.get(id) === incarnation
      )
      return {
        foregroundProcess: sample.verdict === 'observed' ? sample.processName : null,
        hasChildProcesses: true,
        childProcessEvidence: 'unverifiable',
        foregroundObservation: {
          ...sample,
          ptyId: id,
          ptyIncarnationId: incarnation,
          authorityGeneration: this.foregroundAuthority,
          observationEpoch: ++this.foregroundEpoch,
          capturedAgeMs: Math.max(0, Date.now() - requestedAt)
        }
      }
    }
    const foregroundProcess = await (process.platform === 'win32' && options?.steadyState !== true
      ? confirmLocalPtyForegroundProcess(id, true)
      : getLocalPtyForegroundProcess(id))
    // A steady-state poll never decides adoption or close, so it may read the cached process table.
    const childProcessEvidence = await inspectLocalPtyChildProcesses(
      id,
      options?.steadyState !== true,
      options?.ignoreDetached === true,
      // This provider never proves a shell idle, so the pane re-checks anyway; keep the cheap job-only read.
      options?.jobMembershipOnly === true ||
        steadyPollJudgesByJobMembership(options, foregroundProcess)
    )
    // Neither asynchronous inspection may publish a replacement pane's identity.
    if (ptyProcesses.get(id) !== proc || ptyIncarnations.get(id) !== incarnation) {
      return {
        foregroundProcess: null,
        hasChildProcesses: true,
        childProcessEvidence: 'unverifiable'
      }
    }
    return {
      foregroundProcess,
      hasChildProcesses: childProcessEvidence !== 'no-children',
      childProcessEvidence
    }
  }

  getForegroundProcess = getLocalPtyForegroundProcess
  confirmForegroundProcess = (id: string): Promise<string | null> =>
    confirmLocalPtyForegroundProcess(id)
  confirmShellForeground = confirmLocalPtyShellForeground

  async serialize(_ids: string[]): Promise<string> {
    return '{}'
  }
  async revive(_state: string): Promise<void> {
    /* re-spawning handles local revival */
  }

  async listProcesses(opts?: { ptyIds?: readonly string[] }): Promise<PtyProcessInfo[]> {
    return listLocalPtyProcesses(opts?.ptyIds)
  }

  hasProvenWslPty(id: string, expectedIncarnationId?: string): boolean {
    const incarnation = ptyIncarnations.get(id)
    return (
      ptyProcesses.has(id) &&
      incarnation !== undefined &&
      (expectedIncarnationId === undefined || expectedIncarnationId === incarnation) &&
      Boolean(ptyWslDistroById.get(id)?.trim())
    )
  }

  getDefaultShell(): Promise<string> {
    return getDefaultLocalPtyShell(() => this.opts)
  }

  getProfiles = getLocalPtyProfiles
  onData = onLocalPtyData

  // Local PTYs don't replay -- this is for remote reconnection
  onReplay(_callback: (payload: { id: string; data: string }) => void): () => void {
    return () => {}
  }

  onExit = onLocalPtyExit
  killOrphanedPtys = killOrphanedLocalPtys
  advanceGeneration = advanceLoadGeneration
  getPtyProcess = getLocalPtyProcess
  killAll = killAllLocalPtys
}
