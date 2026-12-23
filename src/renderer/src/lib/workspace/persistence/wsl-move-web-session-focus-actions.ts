import {
  LOCAL_EXECUTION_HOST_ID,
  canonicalExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { WslMoveUseLocallyResult } from '../../../../../shared/wsl-move/wsl-moved-project'
import {
  folderWorkspaceKey,
  parseWorkspaceKey,
  worktreeWorkspaceKey,
  type WorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { getWorktreeVisitTimestamp } from '../activation/worktree-visit-recency'
import type { WslMoveSessionFocus } from './wsl-move-web-session-focus'

function activeFolderWorkspaceId(session: WslMoveSessionFocus): string | null {
  const key = session.activeWorkspaceKey ?? session.activeWorktreeId
  const parsed = key ? parseWorkspaceKey(key) : null
  return parsed?.type === 'folder' ? parsed.folderWorkspaceId : null
}

function activeRepoId(session: WslMoveSessionFocus): string | null {
  if (activeFolderWorkspaceId(session)) {
    return null
  }
  const key = session.activeWorkspaceKey ?? session.activeWorktreeId
  const parsed = key ? parseWorkspaceKey(key) : null
  const worktreeId = parsed?.type === 'worktree' ? parsed.worktreeId : session.activeWorktreeId
  return worktreeId ? getRepoIdFromWorktreeId(worktreeId) : null
}

function focusInReleasedScope(
  session: WslMoveSessionFocus,
  released: Extract<WslMoveUseLocallyResult, { released: true }>
): boolean {
  const folder = activeFolderWorkspaceId(session)
  if (folder) {
    return released.folderWorkspaceIds.includes(folder)
  }
  const repoId = activeRepoId(session)
  return repoId !== null && released.repoIds.includes(repoId)
}

function pickReleasedLocalWorktree(state: AppState, repoId: string): string | null {
  const candidates = (selectWorktreesByRepo(state)[repoId] ?? []).filter(
    (worktree) => (worktree.hostId ?? LOCAL_EXECUTION_HOST_ID) === LOCAL_EXECUTION_HOST_ID
  )
  const main = candidates.find((worktree) => worktree.isMainWorktree)
  if (main) {
    return main.id
  }
  return (
    candidates.reduce<(typeof candidates)[number] | null>(
      (best, worktree) =>
        !best ||
        (getWorktreeVisitTimestamp(state.lastVisitedAtByWorktreeId, worktree) ?? 0) >
          (getWorktreeVisitTimestamp(state.lastVisitedAtByWorktreeId, best) ?? 0)
          ? worktree
          : best,
      null
    )?.id ?? null
  )
}

export async function releaseWslMoveWebSessionFocus(
  released: Extract<WslMoveUseLocallyResult, { released: true }>
): Promise<void> {
  const hostId = toRuntimeExecutionHostId(`wsl:${released.distro.trim().toLowerCase()}`)
  const session = await window.api.session.get(hostId)
  if (focusInReleasedScope(session, released)) {
    await window.api.session.patch(
      {
        activeRepoId: null,
        activeWorkspaceExecutionHostId: null,
        activeWorktreeId: null,
        activeWorkspaceKey: null
      },
      hostId
    )
  }
  const state = useAppStore.getState()
  if (
    canonicalExecutionHostId(state.activeWorkspaceExecutionHostId) !== hostId ||
    !focusInReleasedScope(state, released)
  ) {
    return
  }
  const folderId = activeFolderWorkspaceId(state)
  const repoId = activeRepoId(state)
  const localWorktreeId = repoId ? pickReleasedLocalWorktree(state, repoId) : null
  const activeWorkspaceKey: WorkspaceKey | null = folderId
    ? folderWorkspaceKey(folderId)
    : localWorktreeId
      ? worktreeWorkspaceKey(localWorktreeId)
      : null
  const patch = {
    activeRepoId: folderId ? null : repoId,
    activeWorkspaceExecutionHostId: LOCAL_EXECUTION_HOST_ID,
    activeWorktreeId: folderId ? folderWorkspaceKey(folderId) : localWorktreeId,
    activeWorkspaceKey
  } as const
  useAppStore.setState(patch)
  await window.api.session.patch(patch)
}
