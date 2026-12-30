import type { MioRuntimeWithResolveBrowserNetworkExecutionHostForWorktree } from '../terminal/launch/terminal-workspace-scope'
import type { MioRuntimeWithTransitionGraphReloadToTerminalState } from '../session-graph/session-graph-authority'
import type { ResolvedWorktree } from './catalog/runtime-worktree-path-identity'
import type { Repo } from '../../../shared/repository/repo-types'
import type { ProjectExecutionRuntimeResolution } from '../../../shared/execution-host/project-execution-runtime'
import {
  getConnectionExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import {
  resolveLocalLaunchScopeRuntime,
  resolveLocalProjectRuntimeForRepo
} from '../../workspaces/execution-host/local-project-runtime-resolution'
import {
  getLocalProjectRuntimeWslDistroForRuntime,
  getLocalProjectWorktreeGitOptions,
  getLocalProjectWorktreeGitOptionsForRuntime
} from '../../workspaces/execution-host/project-runtime-git-options'
import { resolveWorktreeHostRouting } from './catalog/worktree-launch-host-repo'
import { isFloatingWorkspaceSelector } from '../../../shared/workspace/identity/floating-workspace-worktree'
import { RuntimeMarkdownTabOperations } from '../files/paths/runtime-markdown-tab-operations'
import type { ResolvedRuntimeFileTarget } from '../files/file-target'
import { assertWslBridgePathOnline } from '../../wsl/host-lifecycle/wsl-bridge-offline'

function localRuntimeTargetOptions(
  repo: Repo | undefined,
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): Pick<ResolvedRuntimeFileTarget, 'wslDistro' | 'localGitOptions'> {
  if (!projectRuntime) {
    return {}
  }
  const wslDistro = getLocalProjectRuntimeWslDistroForRuntime(projectRuntime)
  const localGitOptions = repo
    ? getLocalProjectWorktreeGitOptionsForRuntime(repo, projectRuntime)
    : undefined
  return {
    ...(wslDistro ? { wslDistro } : {}),
    ...(localGitOptions && Object.keys(localGitOptions).length ? { localGitOptions } : {})
  }
}

export abstract class RuntimeWorkspaceFileTargets extends RuntimeMarkdownTabOperations {
  protected abstract floatingWorkspaceToResolvedWorktree(
    ...args: Parameters<
      MioRuntimeWithResolveBrowserNetworkExecutionHostForWorktree['floatingWorkspaceToResolvedWorktree']
    >
  ): ReturnType<
    MioRuntimeWithResolveBrowserNetworkExecutionHostForWorktree['floatingWorkspaceToResolvedWorktree']
  >

  protected abstract resolveFloatingWorkspacePath(
    ...args: Parameters<
      MioRuntimeWithResolveBrowserNetworkExecutionHostForWorktree['resolveFloatingWorkspacePath']
    >
  ): ReturnType<
    MioRuntimeWithResolveBrowserNetworkExecutionHostForWorktree['resolveFloatingWorkspacePath']
  >

  protected abstract resolveFolderWorkspaceLaunchScope(
    ...args: Parameters<
      MioRuntimeWithTransitionGraphReloadToTerminalState['resolveFolderWorkspaceLaunchScope']
    >
  ): ReturnType<
    MioRuntimeWithTransitionGraphReloadToTerminalState['resolveFolderWorkspaceLaunchScope']
  >

  // Route by worktree host before repo id: same-id host twins and runtime-nested targets cannot use this client's arbitrary repo row (#11163).
  protected async resolveRuntimeGitTarget(worktreeSelector: string): Promise<{
    worktree: ResolvedWorktree
    repo?: Repo
    executionHostId: ExecutionHostId
    localGitOptions?: { wslDistro?: string }
  }> {
    const store = this.requireStore()
    const worktree = await this.resolveGitWorktreeSelector(worktreeSelector)
    const routing = resolveWorktreeHostRouting(store.getRepos(), worktree)
    if (routing.kind === 'ambiguous') {
      throw new Error('worktree_execution_host_unresolved')
    }
    const executionHostId = routing.kind === 'resolved' ? routing.hostId : LOCAL_EXECUTION_HOST_ID
    if (executionHostId === LOCAL_EXECUTION_HOST_ID) {
      assertWslBridgePathOnline(worktree.path)
    }
    // Metadata only (shared-link paths, source-control AI defaults); routing is `executionHostId`.
    const repo =
      (routing.kind === 'resolved' ? routing.repo : null) ?? store.getRepo(worktree.repoId)
    const localGitOptions =
      repo && executionHostId === LOCAL_EXECUTION_HOST_ID
        ? getLocalProjectWorktreeGitOptions(store, repo)
        : {}
    return { worktree, repo, executionHostId, localGitOptions }
  }

  // Resolve the worktree's filesystem host; getRepo(id) conflates host twins, runtime targets, unresolved owners and local paths (#11163).
  async resolveRuntimeFileTarget(worktreeSelector: string): Promise<ResolvedRuntimeFileTarget> {
    // Floating workspaces have no row; resolve their authority centrally.
    if (isFloatingWorkspaceSelector(worktreeSelector)) {
      return {
        worktree: this.floatingWorkspaceToResolvedWorktree(
          await this.resolveFloatingWorkspacePath()
        ),
        executionHostId: LOCAL_EXECUTION_HOST_ID
      }
    }
    const folderScope = await this.resolveFolderWorkspaceLaunchScope(worktreeSelector)
    if (folderScope?.folderWorkspace) {
      // Folder inference already rejects ambiguity; no repo row or runtime-environment owner can override it.
      const executionHostId = getConnectionExecutionHostId(folderScope.connectionId)
      if (executionHostId === LOCAL_EXECUTION_HOST_ID) {
        assertWslBridgePathOnline(folderScope.folderWorkspace.folderPath)
      }
      const folderRuntime =
        executionHostId === LOCAL_EXECUTION_HOST_ID
          ? resolveLocalLaunchScopeRuntime(this.requireStore(), folderScope)
          : undefined
      return {
        worktree: this.folderWorkspaceToResolvedWorktree(folderScope.folderWorkspace),
        executionHostId,
        ...localRuntimeTargetOptions(undefined, folderRuntime),
        isFolderWorkspace: true,
        isRegisteredWorkspace: true
      }
    }

    return this.runtimeFileTargetForWorktree(
      await this.resolveGitWorktreeSelector(worktreeSelector)
    )
  }

  protected runtimeFileTargetForWorktree(worktree: ResolvedWorktree): ResolvedRuntimeFileTarget {
    const store = this.requireStore()
    const routing = resolveWorktreeHostRouting(store.getRepos(), worktree)
    if (routing.kind === 'ambiguous') {
      throw new Error('worktree_execution_host_unresolved')
    }
    const executionHostId = routing.kind === 'resolved' ? routing.hostId : LOCAL_EXECUTION_HOST_ID
    if (executionHostId === LOCAL_EXECUTION_HOST_ID) {
      assertWslBridgePathOnline(worktree.path)
    }
    const repo =
      (routing.kind === 'resolved' ? routing.repo : null) ?? store.getRepo(worktree.repoId)
    const projectRuntime = repo ? resolveLocalProjectRuntimeForRepo(store, repo) : undefined
    return {
      worktree,
      executionHostId,
      isRegisteredWorkspace: routing.kind === 'resolved' && routing.repo !== null,
      ...(executionHostId === LOCAL_EXECUTION_HOST_ID
        ? localRuntimeTargetOptions(repo, projectRuntime)
        : {})
    }
  }
}
