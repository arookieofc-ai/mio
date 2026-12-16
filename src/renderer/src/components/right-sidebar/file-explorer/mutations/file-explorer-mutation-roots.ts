import {
  createNormalizedPathInsideOrEqualMatcher,
  hasNormalizedPathAncestor,
  normalizeRuntimePathForComparison
} from '../../../../../../shared/file-access/cross-platform-path'
import type { TreeNode } from '../tree/file-explorer-types'

/** Moving or deleting a selected folder already handles its selected descendants. */
export function selectFileExplorerMutationRoots(nodes: readonly TreeNode[]): TreeNode[] {
  const folders = nodes.filter((node) => node.isDirectory)
  if (!folders.length) {
    return [...nodes]
  }
  if (folders.length === 1) {
    const folder = folders[0]
    const matches = createNormalizedPathInsideOrEqualMatcher(folder.path)
    return nodes.filter(
      (node) => node === folder || !matches(normalizeRuntimePathForComparison(node.path))
    )
  }

  const directories = new Map<string, TreeNode | null>()
  for (const node of folders) {
    const key = normalizeRuntimePathForComparison(node.path)
    const previous = directories.get(key)
    directories.set(key, previous === undefined || previous === node ? node : null)
  }
  return nodes.filter((node) => {
    const path = normalizeRuntimePathForComparison(node.path)
    const exact = directories.get(path)
    return (exact === undefined || exact === node) && !hasNormalizedPathAncestor(path, directories)
  })
}

export function remainingFileExplorerSelection(
  nodes: readonly TreeNode[],
  deletedRoots: readonly TreeNode[]
): Set<string> {
  const deleted = new Set(deletedRoots.map((node) => normalizeRuntimePathForComparison(node.path)))
  const remaining = new Set<string>()
  for (const node of nodes) {
    const path = normalizeRuntimePathForComparison(node.path)
    if (!deleted.has(path) && !hasNormalizedPathAncestor(path, deleted)) {
      remaining.add(node.path)
    }
  }
  return remaining
}
