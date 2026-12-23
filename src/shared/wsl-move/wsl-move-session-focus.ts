import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../execution-host/execution-host'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../workspace-session/workspace-session-state-types'
import { parseWorkspaceKey, worktreeWorkspaceKey } from '../workspace/identity/workspace-scope'

export type WslMoveSessionFocusScope = {
  inScope: (owner: string) => boolean
  worktreeId: (worktreeId: string) => string
  destinationHostId: ExecutionHostId
}

type SessionGlobals = Pick<
  WorkspaceSessionState,
  'activeWorktreeId' | 'activeWorkspaceKey' | 'activeWorkspaceExecutionHostId'
>

export function wslMoveSessionGlobalsPatch(
  session: SessionGlobals,
  scope: WslMoveSessionFocusScope
): WorkspaceSessionPatch | null {
  const host = session.activeWorkspaceExecutionHostId
  // Focus already on a host (the WSL one included) names that host's ids, not the moved local ones.
  if (host && host !== LOCAL_EXECUTION_HOST_ID) {
    return null
  }
  const worktreeId = session.activeWorktreeId
  const key = session.activeWorkspaceKey
  const movedWorktree = worktreeId ? scope.inScope(worktreeId) : false
  const movedKey = key ? scope.inScope(key) : false
  if (!movedWorktree && !movedKey) {
    return null
  }
  const parsedKey = key && movedKey ? parseWorkspaceKey(key) : null
  return {
    activeWorkspaceExecutionHostId: scope.destinationHostId,
    ...(worktreeId && movedWorktree ? { activeWorktreeId: scope.worktreeId(worktreeId) } : {}),
    ...(parsedKey?.type === 'worktree'
      ? {
          activeWorkspaceKey: worktreeWorkspaceKey(scope.worktreeId(parsedKey.worktreeId))
        }
      : {})
  }
}

export function wslMoveReleasedSessionFocusPatch(
  session: SessionGlobals & Pick<WorkspaceSessionState, 'tabsByWorktree'>,
  scope: WslMoveSessionFocusScope
): WorkspaceSessionPatch | null {
  if (session.activeWorkspaceExecutionHostId !== scope.destinationHostId) {
    return null
  }
  const hostWorktreeId = session.activeWorktreeId
  const key = session.activeWorkspaceKey
  const releasedWorktree = hostWorktreeId ? scope.inScope(hostWorktreeId) : false
  if (!releasedWorktree && !(key && scope.inScope(key))) {
    return null
  }
  if (!releasedWorktree) {
    // A folder workspace keeps its id on the host; only the host changes back.
    return { activeWorkspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID }
  }
  const localWorktreeId =
    Object.keys(session.tabsByWorktree).find(
      (id) => id !== hostWorktreeId && scope.worktreeId(id) === hostWorktreeId
    ) ?? null
  return {
    activeWorkspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    activeWorktreeId: localWorktreeId,
    activeWorkspaceKey: localWorktreeId ? worktreeWorkspaceKey(localWorktreeId) : null
  }
}
