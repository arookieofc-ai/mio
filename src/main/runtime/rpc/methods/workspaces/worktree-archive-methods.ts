import {
  WorktreeArchive,
  WorktreeRestore
} from '../../../../../shared/rpc-contract/workspaces/worktree-params'
import {
  queueWorkspaceArchive,
  queueWorkspaceRestore
} from '../../../workspaces/lifecycle/workspace-lifecycle-commands'
import { workspaceMethod } from '../method-by-permission'
import { resolvePairedCallerHostId } from '../pairing/paired-caller-host-id'

// Not on the mobile allowlist or in the CLI until archive ships (WORKSPACE_ARCHIVE_SUPPORTED).
export const WORKTREE_ARCHIVE_METHODS = [
  workspaceMethod('worktree.archive', WorktreeArchive, async (params, { runtime }) => {
    const hostId = resolvePairedCallerHostId(
      () => runtime.listRepos(),
      params.worktree,
      params.hostId
    )
    return queueWorkspaceArchive(runtime, params.worktree, hostId, () =>
      runtime.archiveManagedWorktree(params.worktree, hostId ? { hostId } : {})
    )
  }),
  workspaceMethod('worktree.restore', WorktreeRestore, async (params, { runtime }) => {
    const hostId = resolvePairedCallerHostId(
      () => runtime.listRepos(),
      params.worktree,
      params.hostId
    )
    return queueWorkspaceRestore(runtime, params.worktree, hostId, () =>
      runtime.restoreArchivedWorktree(params.worktree, {
        ...(hostId ? { hostId } : {}),
        ...(params.setupDecision ? { setupDecision: params.setupDecision } : {})
      })
    )
  })
]
