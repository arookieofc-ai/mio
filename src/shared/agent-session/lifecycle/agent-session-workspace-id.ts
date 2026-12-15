import { LOCAL_EXECUTION_HOST_ID } from '../../execution-host/execution-host'
import { normalizeWindowsDriveWorktreeId } from '../../worktree/id'
import type { AgentSessionExecutionLocation } from './agent-session-record'

/** Canonicalize a local Windows drive workspace ID (`repoId::D:\a\b` → `repoId::D:/a/b`) while
 *  leaving remote execution hosts, folder workspaces, UNC/WSL paths, and POSIX paths untouched. */
export function canonicalLocalAgentSessionWorkspaceId(
  location: Pick<AgentSessionExecutionLocation, 'executionHostId' | 'workspaceId' | 'workspaceKind'>
): string {
  if (location.executionHostId !== LOCAL_EXECUTION_HOST_ID || location.workspaceKind === 'folder') {
    return location.workspaceId
  }
  return normalizeWindowsDriveWorktreeId(location.workspaceId)
}
