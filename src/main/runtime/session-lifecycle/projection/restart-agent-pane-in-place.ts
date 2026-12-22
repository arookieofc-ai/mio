import { MioRuntimeWithAgentPaneRestartPreflight } from './pane-restart-preflight'
import { stopAgentPaneWithOptionalCodexAccountPrep } from '../../../ipc/pty/host-env/codex-restart-runtime'
import { retireReplacedPaneBinding } from '../../../ipc/pty/pane/pane-owner-replacement'
import { makePaneKey, parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { paneStartKey } from '../../terminal/recovery/restored-pane-start'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import { SPLIT_PANE_START_TIMEOUT_MS } from '../../terminal/launch/terminal-split-wait-timeout'
import { TERMINAL_LIMIT_FOLLOWUP_TIMEOUT_MS } from '../../terminal/recovery/terminal-usage-limit'
import { isHostShuttingDown } from '../../../startup/quit/host-shutdown-state'
import { isRemoteRuntimePtyId } from '../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { AgentSessionResumeClaim } from './agent-session-resume-claims'
import type {
  PaneRestartTerminalPane,
  PaneRestartWorker
} from '../../terminal/lifecycle/pane-restart-worker'
import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import type {
  AgentPaneRestartAutomatic,
  AgentPaneRestartRefusal,
  AgentPaneRestartResult
} from './restart-agent-pane-types'

export type { AgentPaneRestartRefusal, AgentPaneRestartResult }

export abstract class MioRuntimeWithRestartAgentPaneInPlace extends MioRuntimeWithAgentPaneRestartPreflight {
  abstract capturePaneRestartWorker(pane: PaneRestartTerminalPane): PaneRestartWorker

  /** Restarts a pane's agent conversation in a new terminal in the same tab and leaf; the spawn
   *  applies whatever account is selected now. Refusals other than `stop_failed` and
   *  `create_failed` stop nothing. `stillCurrent` confirms, last before the stop, that the pane still
   *  runs `session` and should move. A null `providerSession` starts the agent afresh. */
  async restartAgentPaneInPlace(
    ptyId: string,
    session: { agent: TuiAgent; providerSession: AgentProviderSessionMetadata | null },
    stillCurrent: () => boolean | Promise<boolean> = () => true,
    automatic?: AgentPaneRestartAutomatic
  ): Promise<AgentPaneRestartResult> {
    const pty = this.ptysById.get(ptyId)
    const recorded = this.paneOfPty(pty)
    const pane = parsePaneKey(recorded.paneKey ?? '')
    const tabId = recorded.tabId
    if (
      !pty?.connected ||
      pty.connectionId !== null ||
      isRemoteRuntimePtyId(ptyId) ||
      !pane ||
      !tabId
    ) {
      return { ok: false, reason: 'not_local' }
    }
    if (!this.terminalViewSubscribers.everyRemoteViewFollowsHostRespawn(ptyId)) {
      return { ok: false, reason: 'viewer_cannot_follow' }
    }
    const { leafId } = pane
    const paneRef = { worktreeId: pty.worktreeId, tabId, leafId }
    const key = paneStartKey(paneRef)
    const ptyController = this.ptyController
    if (!ptyController?.stopAndWait || this.agentPaneRestartsByPaneKey.has(key)) {
      return { ok: false, reason: 'busy' }
    }
    this.agentPaneRestartsByPaneKey.add(key)
    let finishReplacement: ((id?: string) => void) | undefined
    let replacement: string | undefined
    let stopped = false
    let held: AgentSessionResumeClaim | null = null
    let dispatched = false
    try {
      // An earlier start into this leaf may still be admitting its terminal (a remote viewer's
      // pane-select request in flight, or a retry of the move this host already stopped): it must
      // own the pane first. Gated on the admitted terminal being this one; a still-creating
      // sibling replaces nothing.
      const starter = this.paneStarter()
      const opening = starter.pending(paneRef)
      const waitMs = automatic ? TERMINAL_LIMIT_FOLLOWUP_TIMEOUT_MS : SPLIT_PANE_START_TIMEOUT_MS
      if (opening && (await withTimeout(opening, waitMs, null))?.id !== ptyId) {
        return { ok: false, reason: 'busy' }
      }
      const incarnation = this.ptysById.get(ptyId)?.incarnationId
      // Resolved before the stop, so nothing after it can leave the pane without its agent.
      const { providerSession } = session
      const ownPaneKey = makePaneKey(tabId, leafId)
      const worker = automatic
        ? (automatic.worker ??
          this.capturePaneRestartWorker({
            pty,
            paneKey: ownPaneKey,
            agent: session.agent,
            session: providerSession
          }))
        : undefined
      const resume = await this.resolveAgentPaneRestart(pty, session, automatic)
      if (!resume) {
        return { ok: false, reason: 'no_resume_command' }
      }
      const resumed = providerSession ? { agent: session.agent, providerSession } : null
      // Held from before the live-pane check, so no other resume can start this conversation
      // while it runs or in the gap after the stop. A fresh start has no conversation to hold.
      const claim = resumed
        ? this.agentSessionResumeClaims.claim(resumed, ownPaneKey)
        : { bind: () => {}, settleFailure: () => {} }
      if (!claim) {
        return { ok: false, reason: 'busy' }
      }
      held = claim
      const refuse = (reason: AgentPaneRestartRefusal): AgentPaneRestartResult => {
        claim.settleFailure(false)
        return { ok: false, reason }
      }
      const liveElsewhere = (): Promise<boolean> =>
        resumed
          ? this.isProviderSessionLiveInAnotherPane(resumed, ownPaneKey).catch(() => true)
          : Promise.resolve(false)
      if (await liveElsewhere()) {
        return refuse('busy')
      }
      const wasActive =
        this.mobileSessionTabsByWorktree
          .get(pty.worktreeId)
          ?.tabs.some(
            (tab) =>
              tab.type === 'terminal' &&
              tab.parentTabId === tabId &&
              tab.leafId === leafId &&
              tab.isActive
          ) === true
      // Before stillCurrent (the last awaited check) and the stop, whose exit clears the hook rows:
      // a failed replacement still resumes from it.
      const resumeRecord = await this.sleepResumeRecords
        .capture(pty.worktreeId, new Set([ptyId]))
        .catch(() => null)
      const seedCapture = await this.captureAgentRestartHistorySeed(ptyId)
      if (seedCapture.busy) {
        return refuse('busy')
      }
      const { historySeed } = seedCapture
      if (
        !(await Promise.resolve()
          .then(stillCurrent)
          .catch(() => false))
      ) {
        return refuse('busy')
      }
      // A conversation started outside Mio holds no claim; it may have appeared during that await.
      if (await liveElsewhere()) {
        return refuse('busy')
      }
      // The awaits above let the pane move, change process or gain a viewer: checked again with no
      // await before the stop.
      const checkBeforeStop = (): AgentPaneRestartRefusal | null => {
        if (isHostShuttingDown() || this.ptyController !== ptyController) {
          return 'busy'
        }
        const current = this.ptysById.get(ptyId)
        if (
          !current?.connected ||
          this.isPtyStopRequested(ptyId) ||
          (current.incarnationId ?? null) !== (incarnation ?? null) ||
          this.paneOfPty(current).paneKey !== ownPaneKey
        ) {
          return 'not_local'
        }
        return (
          this.restartRefusalBeforeStop(current) ??
          (automatic && !automatic.beforeStop() ? 'busy' : null)
        )
      }
      // Left as a slept pane is: its next view starts it afresh and resumes the conversation.
      const failedStart = async (): Promise<AgentPaneRestartResult> => {
        // A closed tab or a successor terminal owns the pane now: its saved state stays theirs.
        const bound = this.storedPaneBinding({
          worktreeId: pty.worktreeId,
          tabId,
          leafId
        })
        if (bound === null || (bound !== undefined && bound !== ptyId)) {
          return { ok: false, reason: 'create_failed' }
        }
        if (resumeRecord) {
          await this.sleepResumeRecords.persist(pty.worktreeId, resumeRecord, [ptyId])
        }
        this.forgetStoppedPaneTerminal(pty.worktreeId, tabId, leafId, ptyId)
        return { ok: false, reason: 'create_failed' }
      }
      let releaseRestart: (() => void) | undefined
      try {
        const stopResult = await stopAgentPaneWithOptionalCodexAccountPrep({
          ptyController,
          useCodexAccountPrep: Boolean(automatic && session.agent === 'codex'),
          intentionalPtyStops: this.intentionalPtyStops,
          pty,
          tabId,
          leafId,
          paneKey: ownPaneKey,
          providerSession,
          command: resume.command,
          launchEnv: resume.env,
          worker,
          checkBeforeStop,
          claimReplacement: () => {
            finishReplacement = starter.claimReplacement(paneRef, ptyId)
            return !!finishReplacement
          }
        })
        releaseRestart = stopResult.release
        stopped = stopResult.stopped
        if (!stopResult.ok) {
          claim.settleFailure(false)
          return stopped ? await failedStart() : { ok: false, reason: stopResult.refusal }
        }
        automatic?.afterStop(ownPaneKey)
        // The saved binding still names the stopped terminal, which the create would try to reattach.
        const released = await retireReplacedPaneBinding(this.store, {
          ptyId,
          pane: { worktreeId: pty.worktreeId, tabId, leafId, hostId: undefined }
        })
        if (!released) {
          // Another terminal or a close took the pane meanwhile: nothing is left to resume.
          return refuse('create_failed')
        }
        worker?.assertCreate()
        let terminal: RuntimeTerminalCreate | undefined
        const created = await this.createRuntimeOwnedMobileSessionTerminal(
          pty.worktreeId,
          wasActive,
          undefined,
          {
            command: resume.command,
            env: resume.env,
            ...(automatic
              ? { accountRestart: automatic.beforeLaunch, envToDelete: resume.envToDelete }
              : {}),
            startupCommandDelivery: resume.startupCommandDelivery,
            launchConfig: resume.launchConfig,
            launchAgent: resume.launchAgent,
            launchRuntime: resume.launchRuntime,
            ...(resumed ? { resumeProviderSession: resumed.providerSession } : {}),
            spawnIntent: 'user-resume',
            // A desktop window that didn't hold the pane isn't shown or focused to the new terminal.
            presentation: 'background',
            identity: { tabId, leafId },
            ...(historySeed ? { historySeed } : {}),
            reopensPane: true,
            onPtySpawnDispatched: () => {
              if (automatic?.sameAccount?.() === false) {
                throw new Error('pane_restart_account_changed')
              }
              worker?.assertCreate()
              dispatched = true
            },
            onPtyCreated: (id, result) => {
              claim.bind(id)
              worker?.noteCreated(id, result)
              terminal = result
            }
          }
        )
        const { status, ptyId: id } = created.tab
        const live = id && this.ptysById.get(id)?.connected && !this.isPtyStopRequested(id)
        if (status === 'ready' && live) {
          replacement = id
          return {
            ok: true,
            ptyId: id,
            ...(automatic ? { terminal } : {}),
            ...(stopResult.keptOldAccount ? { keptOldAccount: true } : {})
          }
        }
        // A dispatched spawn may still run an agent: its share stays held, as resume's does.
        claim.settleFailure(dispatched)
        return await failedStart()
      } catch (error) {
        // Admission refusing the pane (its tab closed meanwhile) proves no spawn ran.
        const refusedBeforeSpawn =
          error instanceof Error &&
          (error.message === 'tab_not_found' || error.message === 'terminal_split_source_not_found')
        claim.settleFailure(dispatched && !refusedBeforeSpawn, error)
        console.warn('[runtime] could not restart an agent pane in place', { ptyId, error })
        return stopped ? await failedStart() : { ok: false, reason: 'stop_failed' }
      } finally {
        try {
          worker?.finish(stopped, replacement, automatic?.sameAccount)
        } finally {
          releaseRestart?.()
        }
      }
    } catch (error) {
      // A throw outside the stop and create must not leave the conversation held with no terminal.
      held?.settleFailure(dispatched, error)
      console.warn('[runtime] could not restart an agent pane in place', { ptyId, error })
      return { ok: false, reason: 'create_failed' }
    } finally {
      this.agentPaneRestartsByPaneKey.delete(key)
      finishReplacement?.(replacement ?? (!stopped && pty.connected ? ptyId : undefined))
    }
  }
}
