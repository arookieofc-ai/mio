import {
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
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
  const inProject = (path: string) => {
    const relative = relativePathInsideRoot(root, resolveRuntimePath(workspace.worktreePath, path))
    return relative && relative !== '.ua' && !relative.startsWith('.ua/')
  }
  const dirty = status.entries.some(
    ({ path, oldPath }) => inProject(path) || (oldPath && inProject(oldPath))
  )
  if (!commit) {
    return { head, dirty, files: status.entries, truncated: Boolean(status.didHitLimit) }
  }
  if (!head) {
    return { files: [], truncated: false, unavailable: true, head, dirty }
  }
  const comparison = await getRuntimeGitCommitCompare(workspace, head)
  if (comparison.summary.status !== 'ready') {
    throw new Error('Commit unavailable')
  }
  return {
    head,
    dirty,
    files: comparison.entries,
    truncated: comparison.summary.changedFiles > comparison.entries.length
  }
}
