import { getRepoHostIdentityForParts } from '../../../shared/repository/repo-host-identity'
import { createRepoRowExecutionHostLookup } from '../../../shared/execution-host/worktree-execution-host-resolution'
import type { RuntimeWorkspaceCatalog } from './catalog/workspace-catalog'
import type { MioRuntimeWithListManagedWorktrees } from './managed-workspace-operations'
import type { MioRuntimeWithTransitionGraphReloadToTerminalState } from '../session-graph/session-graph-authority'
import {
  getConnectionExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { ResolvedWorktree } from './catalog/runtime-worktree-path-identity'
import { resolveWorktreeHostRouting } from './catalog/worktree-launch-host-repo'
import {
  findRuntimeWorkspaceFileOwner,
  type RuntimeWorkspaceFileRoot
} from '../../../shared/file-access/runtime-workspace-file-owner'
import { RuntimePreallocatedTerminalHandles } from '../terminal/identity/preallocated-terminal-handles'
export abstract class MioRuntimeWithResolveKnownWorkspaceFileTarget extends RuntimePreallocatedTerminalHandles {
  protected abstract listResolvedWorktrees(
    ...args: Parameters<RuntimeWorkspaceCatalog['listResolvedWorktrees']>
  ): ReturnType<RuntimeWorkspaceCatalog['listResolvedWorktrees']>

  protected abstract buildRuntimeVisibilitySourceMatchersByRepoId(
    ...args: Parameters<
      MioRuntimeWithListManagedWorktrees['buildRuntimeVisibilitySourceMatchersByRepoId']
    >
  ): ReturnType<MioRuntimeWithListManagedWorktrees['buildRuntimeVisibilitySourceMatchersByRepoId']>

  protected abstract isRuntimeWorktreeVisible(
    ...args: Parameters<MioRuntimeWithListManagedWorktrees['isRuntimeWorktreeVisible']>
  ): ReturnType<MioRuntimeWithListManagedWorktrees['isRuntimeWorktreeVisible']>

  protected abstract resolveFolderWorkspaceConnectionId(
    ...args: Parameters<
      MioRuntimeWithTransitionGraphReloadToTerminalState['resolveFolderWorkspaceConnectionId']
    >
  ): ReturnType<
    MioRuntimeWithTransitionGraphReloadToTerminalState['resolveFolderWorkspaceConnectionId']
  >

  protected async resolveKnownWorkspaceFileTarget(
    absolutePath: string,
    executionHostId: ExecutionHostId
  ): Promise<{
    worktree: ResolvedWorktree
    executionHostId: ExecutionHostId
    relativePath: string
  } | null> {
    const targets = new Map<string, RuntimeWorkspaceFileRoot & { worktree: ResolvedWorktree }>()
    const recordTarget = (worktree: ResolvedWorktree, hostId: ExecutionHostId) => {
      if (hostId === executionHostId) {
        targets.set(worktree.id, {
          worktree,
          workspaceId: worktree.id,
          rootPath: worktree.path,
          executionHostId
        })
      }
    }
    const repos = this.store?.getRepos() ?? []
    const repoOwners = createRepoRowExecutionHostLookup(repos)
    const resolvedWorktrees = await this.listResolvedWorktrees()
    const visibilityOwners = createRepoRowExecutionHostLookup(this.store?.getRepos() ?? [])
    const visibilitySourceMatchersByRepoId =
      this.buildRuntimeVisibilitySourceMatchersByRepoId(resolvedWorktrees)
    for (const worktree of resolvedWorktrees) {
      const routing = resolveWorktreeHostRouting(repos, worktree, repoOwners)
      if (routing.kind === 'ambiguous') {
        continue
      }
      if (
        !this.isRuntimeWorktreeVisible(
          worktree,
          routing.kind === 'resolved'
            ? visibilitySourceMatchersByRepoId.get(
                getRepoHostIdentityForParts(worktree.repoId, routing.hostId)
              )
            : undefined,
          true,
          undefined,
          visibilityOwners
        )
      ) {
        continue
      }
      recordTarget(worktree, routing.kind === 'resolved' ? routing.hostId : LOCAL_EXECUTION_HOST_ID)
    }
    for (const folderWorkspace of this.store?.getFolderWorkspaces?.() ?? []) {
      try {
        const candidateConnectionId = this.resolveFolderWorkspaceConnectionId(folderWorkspace)
        const worktree = this.folderWorkspaceToResolvedWorktree(folderWorkspace)
        recordTarget(worktree, getConnectionExecutionHostId(candidateConnectionId))
      } catch {
        // An ambiguous folder workspace has no single filesystem authority.
      }
    }

    const owner = findRuntimeWorkspaceFileOwner(targets.values(), absolutePath, executionHostId)
    if (!owner) {
      return null
    }
    const target = targets.get(owner.workspaceId)
    return target
      ? { worktree: target.worktree, executionHostId, relativePath: owner.relativePath }
      : null
  }
}
