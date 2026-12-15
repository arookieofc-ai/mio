import { useMemo } from 'react'
import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { hostWorktreeTarget } from '../../../../shared/worktree/host-qualified-identity'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import {
  selectWorktreesByRepo,
  selectFolderWorkspaces
} from '@/store/workspaces/catalog/workspace-record-fields'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'

/** A floating ID says nothing about a remote catalog owner, so only a concrete context workspace does. */
export function resolveAgentPickerWorkspaceId(args: {
  worktreeId: string | undefined
  contextWorktreeId: string | undefined
  runtimeHost: boolean
}): string | undefined {
  const contextWorktreeId =
    args.contextWorktreeId === FLOATING_TERMINAL_WORKTREE_ID ? undefined : args.contextWorktreeId
  if (args.worktreeId && args.worktreeId !== FLOATING_TERMINAL_WORKTREE_ID) {
    return args.worktreeId
  }
  return args.runtimeHost ? contextWorktreeId : (args.worktreeId ?? contextWorktreeId)
}

export function useAgentPickerConcreteWorkspace(
  state: AppState,
  workspaceId: string | undefined,
  hostId: ExecutionHostId | undefined
): boolean {
  const worktrees = selectWorktreesByRepo(state)
  const folders = selectFolderWorkspaces(state)
  return useMemo(() => {
    if (!workspaceId || !hostId) {
      return false
    }
    return Boolean(
      selectWorkspaceByHostTarget(
        { worktreesByRepo: worktrees ?? {}, folderWorkspaces: folders ?? [] },
        hostWorktreeTarget({ id: workspaceId, hostId })
      )
    )
  }, [workspaceId, hostId, worktrees, folders])
}
