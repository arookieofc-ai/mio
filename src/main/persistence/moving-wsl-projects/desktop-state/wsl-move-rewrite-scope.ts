import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import {
  normalizeWorkspaceSessionKeyToWorkspaceId,
  parseWorkspaceKey
} from '../../../../shared/workspace/identity/workspace-scope'
import { rewriteMiodMigrationWorktreeId } from '../../migrating-miod-catalog/path-rewrite/miod-migration-path-rewrite'
import type { WslMoveDesktopRewriteContext } from './wsl-move-desktop-rewrite-stores'

export type WslMoveRewriteScope = {
  inScope: (owner: string) => boolean
  repoInScope: (repoId: string) => boolean
  worktreeId: (worktreeId: string) => string
  path: (value: string) => string
  destinationHostId: WslMoveDesktopRewriteContext['destinationHostId']
}

export function wslMoveRewriteScope(context: WslMoveDesktopRewriteContext): WslMoveRewriteScope {
  const { source } = context.cutover.manifest
  const repoIds = new Set(source.scopeRepoIds)
  const folderWorkspaceIds = new Set(source.scopeFolderWorkspaceIds)
  return {
    inScope: (owner) => {
      const parsed = parseWorkspaceKey(owner)
      if (parsed?.type === 'folder') {
        return folderWorkspaceIds.has(parsed.folderWorkspaceId)
      }
      const id = normalizeWorkspaceSessionKeyToWorkspaceId(owner)
      return folderWorkspaceIds.has(id) || repoIds.has(getRepoIdFromWorktreeId(id))
    },
    repoInScope: (repoId) => repoIds.has(repoId),
    worktreeId: (worktreeId) => rewriteMiodMigrationWorktreeId(worktreeId, context.rewritePath),
    path: (value) => context.rewritePath.path(value, 'absolute'),
    destinationHostId: context.destinationHostId
  }
}
