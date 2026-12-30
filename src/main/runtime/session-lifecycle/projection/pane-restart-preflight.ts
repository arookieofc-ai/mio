import { isResumableTuiAgent } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { dropAgentResumeArgvFromCommand } from '../../../../shared/agent-launch/startup/agent-resume-argv-drop'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { replacedPaneBindingState } from '../../../persistence/loading-store/terminal-bindings/replaced-pane-binding'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { WorktreeSleepResumeRecorder } from '../../terminal/stop/worktree-sleep-resume-records'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { PtyHistorySeed } from '../../../providers/pty/provider-contract'
import { MioRuntimeWithResumeAgentSessionInWorkspace } from './resume-agent-session-in-workspace'
import { forgetStoppedPaneTerminal } from './restart-agent-pane-in-place-state'
import type { AgentPaneRestartAutomatic } from './restart-agent-pane-types'

/** What a pane's in-place restart resolves and refuses before any stop is attempted. */
export abstract class MioRuntimeWithAgentPaneRestartPreflight extends MioRuntimeWithResumeAgentSessionInWorkspace {
  protected readonly agentPaneRestartsByPaneKey = new Set<string>()
  protected abstract readonly sleepResumeRecords: WorktreeSleepResumeRecorder
  protected abstract captureAgentRestartHistorySeed(
    ptyId: string
  ): Promise<{ busy: true } | { busy: false; historySeed?: PtyHistorySeed }>

  /** The restart's resume command; null when the pane's conversation cannot be relaunched. An
   *  automatic switch additionally requires a same-platform resumable-agent resume command. */
  protected async resolveAgentPaneRestart(
    pty: RuntimePtyWorktreeRecord,
    session: { agent: TuiAgent; providerSession: AgentProviderSessionMetadata | null },
    automatic?: AgentPaneRestartAutomatic
  ) {
    const { providerSession } = session
    const resume = await this.resolveTerminalWorkspaceLaunchScope(`id:${pty.worktreeId}`)
      .then((workspace) =>
        providerSession
          ? this.resolveMobileSessionResumeCommand(workspace, {
              ...session,
              providerSession,
              launchConfig: pty.launchConfig ?? undefined
            })
          : this.resolveMobileSessionTerminalCommand(workspace, { agent: session.agent })
      )
      .catch(() => null)
    if (
      !resume ||
      (automatic &&
        (!providerSession ||
          !resume.command ||
          resume.launchRuntime?.platform !== process.platform ||
          resume.launchAgent !== session.agent ||
          !isResumableTuiAgent(session.agent) ||
          dropAgentResumeArgvFromCommand({
            command: resume.command,
            agent: session.agent,
            providerSession
          }).status !== 'dropped'))
    ) {
      return null
    }
    return resume
  }

  /** What a restart refuses last, with no await before its stop: a viewer an older Mio would
   *  leave on a dead pane, or a saved layout that gives the pane to another terminal or lacks its
   *  tab, so the binding retire after the stop would refuse. Reads the partition the retire reads. */
  protected restartRefusalBeforeStop(
    pty: RuntimePtyWorktreeRecord
  ): 'viewer_cannot_follow' | 'saved_layout_differs' | null {
    if (!this.terminalViewSubscribers.everyRemoteViewFollowsHostRespawn(pty.ptyId)) {
      return 'viewer_cannot_follow'
    }
    const recorded = this.paneOfPty(pty)
    const leafId = parsePaneKey(recorded.paneKey ?? '')?.leafId
    const saved = this.store?.getWorkspaceSession?.(LOCAL_EXECUTION_HOST_ID)
    const taken =
      saved !== undefined &&
      recorded.tabId !== null &&
      leafId !== undefined &&
      replacedPaneBindingState(saved, {
        worktreeId: pty.worktreeId,
        tabId: recorded.tabId,
        leafId,
        ptyId: pty.ptyId
      }) === 'taken'
    return taken ? 'saved_layout_differs' : null
  }

  /** The terminal service refuses to reattach a terminal it was told to kill, so the pane's row
   *  stops naming it, as the saved layout already does. */
  protected forgetStoppedPaneTerminal(
    worktreeId: string,
    tabId: string,
    leafId: string,
    ptyId: string
  ): void {
    const snapshot = this.mobileSessionTabsByWorktree.get(worktreeId)
    const updated = forgetStoppedPaneTerminal(snapshot, tabId, leafId, ptyId)
    if (updated) {
      this.storeMobileSessionSnapshot(worktreeId, updated)
      this.scheduleMobileSessionTabsChanged(worktreeId)
    }
  }
}
