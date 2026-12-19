import {
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { isGraphArtifact } from '../../../../shared/architecture/understand-anything-graph'
import { getRuntimeGitCommitCompare } from '@/runtime/source-control/git/runtime-git-diff-client'
import { architectureScanRoot, type ArchitectureWorkspace } from './architecture-snapshot'

export async function loadGitChanges(
  workspace: ArchitectureWorkspace,
  commit: boolean,
  signal: AbortSignal
) {
  const status = await getRuntimeGitStatus(workspace, { includeLineStats: false, signal })
  signal.throwIfAborted()
  const { head } = status
  if (status.readError) {
    throw new Error(status.readError)
  }
  const root = architectureScanRoot(workspace)
  const paths = new Set<string>()
  for (const { path, oldPath } of status.entries) {
    for (const file of [path, oldPath]) {
      if (!file) {
        continue
      }
      const relative = relativePathInsideRoot(
        root,
        resolveRuntimePath(workspace.worktreePath, file)
      )
      if (relative && !isGraphArtifact(relative)) {
        paths.add(relative)
      }
    }
  }
  const working = {
    paths: Array.from(paths).slice(0, 12),
    count: paths.size,
    truncated: Boolean(status.didHitLimit)
  }
  const dirty = paths.size > 0
  if (!commit) {
    return { head, dirty, working, files: status.entries, truncated: Boolean(status.didHitLimit) }
  }
  if (!head) {
    return { files: [], truncated: false, unavailable: true, head, dirty, working }
  }
  const comparison = await getRuntimeGitCommitCompare(workspace, head)
  if (comparison.summary.status !== 'ready') {
    throw new Error('Commit unavailable')
  }
  return {
    head,
    dirty,
    working,
    files: comparison.entries,
    truncated: comparison.summary.changedFiles > comparison.entries.length
  }
}
