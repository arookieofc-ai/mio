import { useAppStore } from '@/store/index'
import { getFileExplorerOperationOwner } from '../navigation/file-explorer-operation-owner'
import type { FileExplorerRowProjection } from './file-explorer-row-projection'
import type { DirCache, TreeNode, UseFileExplorerTreeResult } from './file-explorer-types'

// Each newly expanded folder can start a host read.
const MAX_SUBFOLDERS_PER_EXPANSION = 16

export function getSelectedFolderExpansion(
  folder: TreeNode | null,
  { sourceWorkspaceId, dirCache }: UseFileExplorerTreeResult,
  rows: FileExplorerRowProjection,
  expanded: ReadonlySet<string>,
  openFolder: (node: TreeNode) => void
): (() => void) | undefined {
  if (!folder?.isDirectory || !sourceWorkspaceId) {
    return undefined
  }
  if (!expanded.has(folder.path)) {
    return () => openFolder(folder)
  }
  const paths = getSubfolderExpansion(folder, dirCache[folder.path], rows, expanded)
  return paths.length > 0
    ? () => expandFileExplorerSubfolders(sourceWorkspaceId, folder, paths)
    : undefined
}

export function getSubfolderExpansion(
  folder: TreeNode,
  listing: DirCache | undefined,
  rows: FileExplorerRowProjection,
  expanded: ReadonlySet<string>
): string[] {
  if (
    !folder.isDirectory ||
    folder.isSymlink ||
    folder.outsideProject ||
    !folder.operationOwner ||
    folder.operationOwner.kind === 'unresolved' ||
    !expanded.has(folder.path) ||
    !listing ||
    listing.error !== undefined ||
    listing.outsideProject ||
    JSON.stringify(listing.operationOwner) !== JSON.stringify(folder.operationOwner)
  ) {
    return []
  }

  const owner = JSON.stringify(folder.operationOwner)
  const paths: string[] = []
  for (const child of listing.children) {
    if (
      child.isDirectory &&
      !child.isSymlink &&
      !child.outsideProject &&
      !expanded.has(child.path) &&
      rows.hasPath(child.path) &&
      JSON.stringify(child.operationOwner) === owner
    ) {
      paths.push(child.path)
      if (paths.length === MAX_SUBFOLDERS_PER_EXPANSION) {
        break
      }
    }
  }
  return paths
}

export function expandFileExplorerSubfolders(
  workspaceId: string,
  folder: TreeNode,
  paths: readonly string[]
): void {
  const state = useAppStore.getState()
  if (
    state.activeWorktreeId === workspaceId &&
    state.expandedDirs[workspaceId]?.has(folder.path) &&
    JSON.stringify(getFileExplorerOperationOwner(workspaceId)) ===
      JSON.stringify(folder.operationOwner)
  ) {
    state.expandDirs(workspaceId, paths)
  }
}
