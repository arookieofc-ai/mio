import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import type { WslMovePendingRendererRewrite } from '../../../../../shared/wsl-move/wsl-move-renderer-rewrite-types'
import type { WslMoveRendererRewriteScope } from '../../../../../shared/wsl-move/wsl-move-renderer-rewrite-scope'
import { wslMoveSessionGlobalsPatch } from '../../../../../shared/wsl-move/wsl-move-session-focus'
import type {
  WorkspaceSessionPatch,
  WorkspaceSessionState
} from '../../../../../shared/workspace-session/workspace-session-state-types'
import {
  folderWorkspaceKey,
  parseWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'

export type WslMoveSessionFocus = Pick<
  WorkspaceSessionState,
  'activeWorktreeId' | 'activeWorkspaceKey' | 'activeWorkspaceExecutionHostId'
>

export function wslMoveWebSessionFocusPatch(
  session: WslMoveSessionFocus,
  scope: WslMoveRendererRewriteScope,
  move: WslMovePendingRendererRewrite
): WorkspaceSessionPatch | null {
  const host = session.activeWorkspaceExecutionHostId
  if (host && host !== LOCAL_EXECUTION_HOST_ID) {
    return null
  }
  const cleared = !session.activeWorktreeId && !session.activeWorkspaceKey
  const focus = cleared && move.focusBeforePause ? move.focusBeforePause : session
  const owner = focus.activeWorkspaceKey ?? focus.activeWorktreeId
  if (!owner || !scope.hostWorktreeId(owner)) {
    return null
  }
  const patch = wslMoveSessionGlobalsPatch(focus, {
    inScope: (id) => scope.hostWorktreeId(id) !== null,
    worktreeId: (id) => scope.hostWorktreeId(id) ?? id,
    destinationHostId: scope.hostRoute.executionHostId
  })
  if (!patch) {
    return null
  }
  const parsed = parseWorkspaceKey(owner)
  if (parsed?.type === 'folder' || move.scopeFolderWorkspaceIds.includes(owner)) {
    const folderKey = folderWorkspaceKey(
      parsed?.type === 'folder' ? parsed.folderWorkspaceId : owner
    )
    return {
      ...patch,
      activeRepoId: null,
      activeWorkspaceKey: folderKey,
      activeWorktreeId: folderKey
    }
  }
  const id = scope.hostWorktreeId(parsed?.type === 'worktree' ? parsed.worktreeId : owner)
  return id
    ? {
        ...patch,
        activeRepoId: getRepoIdFromWorktreeId(id),
        activeWorkspaceKey: worktreeWorkspaceKey(id),
        activeWorktreeId: id
      }
    : null
}

export async function persistWslMoveWebSessionFocus(
  scope: WslMoveRendererRewriteScope,
  move: WslMovePendingRendererRewrite
): Promise<void> {
  const session = await window.api.session.get()
  const patch = wslMoveWebSessionFocusPatch(session, scope, move)
  if (patch) {
    // The owner must be readable before the local focus points at it.
    await window.api.session.patch(patch, scope.hostRoute.executionHostId)
    await window.api.session.patch(patch)
  }
}
