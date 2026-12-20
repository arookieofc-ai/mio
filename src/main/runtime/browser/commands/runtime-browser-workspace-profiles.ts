import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { getManagedBrowserProfileOwner } from '../../../../shared/browser/profiles/browser-profile-scope'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { BrowserWorkspaceProfiles } from './browser-command-contracts'

export function getRuntimeBrowserWorkspaceProfiles(
  store: RuntimeStore | null | undefined,
  workspace: { id: string; repoId?: string; hostId?: ExecutionHostId }
): BrowserWorkspaceProfiles {
  const hostId = workspace.hostId ?? LOCAL_EXECUTION_HOST_ID
  if (parseExecutionHostId(hostId)?.kind === 'runtime') {
    return {}
  }
  const scope = parseWorkspaceKey(workspace.id)
  const repoId = workspace.repoId ?? getRepoIdFromWorktreeId(workspace.id)
  const repo =
    scope?.type === 'folder'
      ? undefined
      : store?.getRepos().find((row) => row.id === repoId && getRepoExecutionHostId(row) === hostId)
  const owner = getManagedBrowserProfileOwner(
    store?.getSettings().browserProfileScope,
    workspace.id
  )
  const label =
    owner?.kind === 'repo'
      ? repo?.displayName
      : scope?.type === 'folder'
        ? (store?.getFolderWorkspaces?.() ?? []).find(
            (folder) => folder.id === scope.folderWorkspaceId
          )?.name
        : undefined
  return {
    repoProfileId: repo?.browserProfileId || undefined,
    managed: owner ? { owner, label: label || owner.id } : undefined
  }
}
