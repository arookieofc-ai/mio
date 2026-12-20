import { changedFilePaths, type ChangedFile } from '../../../../shared/architecture/change-impact'
import { MAX_IMPACT_FILES } from '../../../../shared/architecture/knowledge-graph-canvas'
import { isArchitecturePath } from '../../../../shared/architecture/project-graph'
import { isGraphArtifact } from '../../../../shared/architecture/understand-anything-graph'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import type { ArchitectureChanges } from './use-architecture-changes'

export function knowledgeGraphChanges(
  root: string,
  data: ArchitectureChanges['data'],
  path?: string
) {
  const unique = new Map<string, ChangedFile>()
  const pathKey = (value: string) =>
    normalizeRuntimePathForComparison(resolveRuntimePath(root, value))
  let truncated = Boolean(data?.truncated)
  for (const file of data?.files ?? []) {
    const paths = changedFilePaths(file).flatMap((value) => {
      const relative = relativePathInsideRoot(root, resolveRuntimePath(root, value))
      if (relative && isGraphArtifact(relative)) {
        return []
      }
      if (!relative || !isArchitecturePath(relative)) {
        truncated = true
        return []
      }
      return [relative]
    })
    const [current, oldPath] = paths
    if (!current) {
      continue
    }
    const key = pathKey(current)
    if (oldPath || !unique.has(key)) {
      unique.set(key, { path: current, oldPath, status: file.status })
    }
  }
  const files = Array.from(unique.values())
  const selected = files.find((file) => file.path === path)
  const included = selected ? [selected] : files.slice(0, MAX_IMPACT_FILES)
  return {
    files,
    selected: selected?.path,
    included,
    paths: included.map(changedFilePaths),
    sourceFile(value: string) {
      const key = pathKey(value)
      return unique.get(key) ?? files.find((file) => file.oldPath && pathKey(file.oldPath) === key)
    },
    truncated: truncated || (!selected && files.length > included.length)
  }
}
