import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getWorktreeLocationIndex } from '@/lib/workspace/ownership/worktree-catalog-locations'
import { getIndexedWorktreeById } from '@/store/slices/worktrees/listing/worktree-catalog-index'

export type WorkspaceSurface = { id: string; path: string }

const surfacesByLocation = new WeakMap<
  ReturnType<typeof getWorktreeLocationIndex>,
  WorkspaceSurface[]
>()

export function getWorktreeSurfaces(
  worktreesByRepo: Record<string, Worktree[]>
): WorkspaceSurface[] {
  const locations = getWorktreeLocationIndex(worktreesByRepo)
  const cached = surfacesByLocation.get(locations)
  if (cached) {
    return cached
  }
  const surfaces: WorkspaceSurface[] = []
  for (const [id, location] of locations) {
    const worktree = Array.isArray(location)
      ? getIndexedWorktreeById(worktreesByRepo, id)
      : worktreesByRepo[location.bucket][location.position]
    if (worktree) {
      surfaces.push({ id, path: worktree.path })
    }
  }
  surfacesByLocation.set(locations, surfaces)
  return surfaces
}

type FolderWorkspaceSurfaceRow = Pick<
  FolderWorkspace,
  'id' | 'folderPath' | 'connectionId' | 'executionHostId'
>

export function createFolderSurfaceSelector() {
  let previous: readonly FolderWorkspaceSurfaceRow[] | undefined
  let surfaces: readonly FolderWorkspaceSurfaceRow[] = []
  return (rows: readonly FolderWorkspaceSurfaceRow[]): readonly FolderWorkspaceSurfaceRow[] => {
    if (rows === previous) {
      return surfaces
    }
    const unchanged =
      previous?.length === rows.length &&
      previous.every((row, index) => {
        const next = rows[index]
        return (
          row === next ||
          (row.id === next.id &&
            row.folderPath === next.folderPath &&
            row.connectionId === next.connectionId &&
            row.executionHostId === next.executionHostId)
        )
      })
    previous = rows
    if (!unchanged) {
      surfaces = rows
    }
    return surfaces
  }
}

/** Only explicitly named hosts may win collisions; default-local owner lookup would let unstamped rows mount another host’s path. */
function getStampedFolderWorkspaceHostId(
  workspace: FolderWorkspaceSurfaceRow
): ExecutionHostId | null {
  const namesOwnHost = Boolean(
    parseExecutionHostId(workspace.executionHostId) ?? workspace.connectionId?.trim()
  )
  return namesOwnHost ? getRepoExecutionHostId(workspace) : null
}

/** Workbench state/keys support one surface per bare workspace ID, unlike host-qualified listing catalogs (STA-4343). Collapse only here; Git IDs encode repo/path so first-wins is lossless. */
export function projectWorkspaceSurfaces({
  worktreeSurfaces,
  folderWorkspaces,
  activeWorkspaceId,
  activeWorkspaceResolvedHostId
}: {
  worktreeSurfaces: WorkspaceSurface[]
  folderWorkspaces: readonly FolderWorkspaceSurfaceRow[]
  /** Read only when `activeWorkspaceResolvedHostId` is set; inert otherwise. */
  activeWorkspaceId: string | null
  /** Resolved (not user-selected) host of the active workspace; the folder tie-break. */
  activeWorkspaceResolvedHostId: ExecutionHostId | null
}): WorkspaceSurface[] {
  if (folderWorkspaces.length === 0) {
    return worktreeSurfaces
  }
  const surfaces = worktreeSurfaces.slice()
  const folderSurfaceIndexById = new Map<string, number>()
  for (const workspace of folderWorkspaces) {
    const id = folderWorkspaceKey(workspace.id)
    const surface = { id, path: workspace.folderPath }
    const existingIndex = folderSurfaceIndexById.get(id)
    if (existingIndex === undefined) {
      folderSurfaceIndexById.set(id, surfaces.length)
      surfaces.push(surface)
      continue
    }
    // Opaque folder IDs can collide across paths; use the active resolved host, requiring explicit row host identity, otherwise retain first-wins.
    if (
      activeWorkspaceResolvedHostId &&
      id === activeWorkspaceId &&
      getStampedFolderWorkspaceHostId(workspace) === activeWorkspaceResolvedHostId
    ) {
      surfaces[existingIndex] = surface
    } else if (surfaces[existingIndex].path !== surface.path) {
      // Report unresolved path drops: that path becomes PTY cwd when no startupCwd exists.
      console.warn('[workspace-surface] dropping colliding folder path', {
        id,
        kept: surfaces[existingIndex].path,
        dropped: surface.path,
        droppedHost: getRepoExecutionHostId(workspace)
      })
    }
  }
  return surfaces
}
