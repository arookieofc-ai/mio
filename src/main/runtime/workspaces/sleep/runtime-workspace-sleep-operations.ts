import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { MioRuntimeWithRestoreStructuredAgentSessionTabsOnce } from '../../session-tabs/chat/structured-session-tab-restoration'
import type { RuntimeWorktreeTerminalSleepResult } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type {
  WorkspaceSleepNotice,
  WorkspaceSleepOutcome
} from '../../../../shared/workspace/lifecycle/workspace-sleep'
import { WorkspaceSleepCoordinator, type LocalSleepRequest } from './workspace-sleep-runtime'
import type { WorkspaceChatStopAdmission } from '../../../native-chat/agent-session-wire/termination/structured-agent-session-workspace-sleep'
import type { AgentSessionWorkspaceSleepResult } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-workspace-sleep'
import { dropStrandedSleepRecord } from '../../terminal/stop/worktree-sleep-resume-records'
import type { RestoredPane } from '../../terminal/recovery/restored-pane-start'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { EphemeralVmRuntimeRecord } from '../../../../shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-runtimes'
import { WorkspaceLifecycleQueue } from '../lifecycle/workspace-lifecycle-queue'
import { MIO_SIDEBAR_INPUTS_IS_MAIN } from '../../../../shared/sidebar-list/feed/sidebar-inputs-switch'
import type {
  RecipeWorkspaceRemoval,
  RecipeWorkspaceRemoveParams
} from '../../../ephemeral-vm/workspace-removal'
import type { RecipeEnvironmentDescription } from '../../../../shared/remote-runtime/ephemeral-vm-recipes/recipe-host-removal'
/** Desktop-only wiring: removal of a workspace whose recipe environment this host provisioned. */
export type RecipeWorkspaceRemovalHooks = {
  owns: (params: RecipeWorkspaceRemoveParams) => boolean
  remove: (params: RecipeWorkspaceRemoveParams) => Promise<RecipeWorkspaceRemoval>
  describe: (hostId: string) => ReadonlyMap<string, RecipeEnvironmentDescription>
}

export abstract class RuntimeWorkspaceSleepOperations extends MioRuntimeWithRestoreStructuredAgentSessionTabsOnce {
  // Switch point: only a build where main produces the sidebar's inputs queues lifecycle commands.
  readonly workspaceLifecycle = MIO_SIDEBAR_INPUTS_IS_MAIN ? new WorkspaceLifecycleQueue() : null
  private recipeWorkspaceRemoval: RecipeWorkspaceRemovalHooks | null = null

  setRecipeWorkspaceRemoval(hooks: RecipeWorkspaceRemovalHooks): void {
    this.recipeWorkspaceRemoval = hooks
  }

  /** Throws when several recipe records claim the workspace, so nothing is destroyed on a guess. */
  ownsRecipeWorkspaceRemoval(params: RecipeWorkspaceRemoveParams): boolean {
    return this.recipeWorkspaceRemoval?.owns(params) ?? false
  }

  removeRecipeWorkspace(params: RecipeWorkspaceRemoveParams): Promise<RecipeWorkspaceRemoval> {
    if (!this.recipeWorkspaceRemoval) {
      throw new Error('This Mio host cannot remove recipe workspaces.')
    }
    return this.recipeWorkspaceRemoval.remove(params)
  }

  /** The recipe environments a phone's delete sheet names, by workspace id, for one host. */
  describeRecipeWorkspaceEnvironments(
    hostId: string
  ): ReadonlyMap<string, RecipeEnvironmentDescription> {
    return this.recipeWorkspaceRemoval?.describe(hostId) ?? new Map()
  }

  abstract sleepTerminalsForWorktree(
    worktreeSelector: string
  ): Promise<RuntimeWorktreeTerminalSleepResult>

  private workspaceSleepCoordinator: WorkspaceSleepCoordinator | null = null

  private get workspaceSleep(): WorkspaceSleepCoordinator {
    this.workspaceSleepCoordinator ??= new WorkspaceSleepCoordinator(this)
    return this.workspaceSleepCoordinator
  }

  /** Sleeps workspaces on their own hosts, each through its lifecycle queue; the window follows.
   *  `admit` gets the last word on each of this host's chats, in its session lane. */
  sleepWorkspaces = (
    request: LocalSleepRequest,
    admit?: WorkspaceChatStopAdmission
  ): Promise<WorkspaceSleepOutcome[]> => this.workspaceSleep.sleep(request, admit)

  /** A project move's stop of a workspace's chats on this host, for one its Sleep could not reach. */
  stopLocalWorkspaceChats = (worktreeId: string): Promise<AgentSessionWorkspaceSleepResult> =>
    this.workspaceSleep.stopOwnChats(worktreeId)

  /** The window or a phone opened the workspace: a sleep still running leaves its VM up. */
  noteWorkspaceReopened = (worktreeId: string): void => this.workspaceSleep.noteReopened(worktreeId)

  private sessionForWorktree(worktreeId: string) {
    return this.store?.getWorkspaceSession?.(this.getWorkspaceSessionHostIdForWorktree(worktreeId))
  }

  /** The wake records this host keeps for one of its workspaces. */
  wakeRecordsForWorktree(worktreeId: string): SleepingAgentSessionRecord[] {
    return Object.values(
      this.sessionForWorktree(worktreeId)?.sleepingAgentSessionsByPaneKey ?? {}
    ).filter((record) => record.worktreeId === worktreeId)
  }

  /** The tabs the window last saved for one of this host's workspaces, desktop-only ones included. */
  savedTabsForWorktree(worktreeId: string): readonly Tab[] {
    return this.sessionForWorktree(worktreeId)?.unifiedTabs?.[worktreeId] ?? []
  }

  /** `worktree.sleep` from a phone or the CLI: this host's own workspace, its chats included. */
  async sleepManagedWorktree(
    worktreeSelector: string,
    opts: { replyOnAcceptance?: boolean; markChatsAsleep?: boolean } = {}
  ): Promise<{ worktreeId: string } & Partial<WorkspaceSleepOutcome>> {
    const worktree = await this.resolveWorkspaceSelector(worktreeSelector)
    return this.workspaceSleep.sleepOwnWorktree(worktree.id, opts)
  }

  /** A phone's wake, queued: it waits out a sleep still running, and a delete cancels it. Never rejects. */
  protected queueSleepingAgentWake(worktreeId: string): Promise<void> {
    return this.workspaceSleep
      .wake(worktreeId)
      .catch((error: unknown) => console.warn('[runtime] sleeping agent wake failed', error))
  }

  /** Opening a workspace wakes its recipe VM, if this host holds one; resolves with the VM's record. */
  wakeWorkspaceVm = (worktreeId: string): Promise<EphemeralVmRuntimeRecord | null> =>
    this.workspaceSleep.wakeVm(worktreeId)

  /** The window opened a slept pane; main resumes it and the window attaches. */
  resumeSleptPane = (pane: RestoredPane, automatic?: boolean): Promise<boolean> =>
    this.workspaceSleep.resumePane(pane, automatic)

  /** The window reopened a slept agent whose tab is gone in a fresh tab; this record is spent. */
  async retireStrandedSleepRecord(worktreeId: string, paneKey: string): Promise<void> {
    await this.commitWorkspaceSessionEdit(
      this.getWorkspaceSessionHostIdForWorktree(worktreeId),
      (session) => dropStrandedSleepRecord(session, worktreeId, paneKey)
    )
  }

  wakeWindowHibernatedAgents = (worktreeId: string): void => {
    this.notifier?.resumeSleepingAgents?.(worktreeId)
  }

  notifyWorkspaceSleep = (notice: WorkspaceSleepNotice): void => {
    this.notifier?.workspaceSleepChanged?.(notice)
  }
}
