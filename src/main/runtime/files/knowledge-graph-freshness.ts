import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { directGit } from '../../ssh/direct/direct-ssh-workspace'
import { relativePathInsideRoot } from '../../../shared/file-access/cross-platform-path'
import {
  isGraphArtifact,
  type GraphRevisionChanges
} from '../../../shared/architecture/understand-anything-graph'
import { resolveGraphTarget, type GraphHost } from './architecture-knowledge-graph'

export async function graphRevisionChanges(
  host: GraphHost,
  params: { worktree: string; scanRoot?: string; head: string; commit: string },
  signal?: AbortSignal
): Promise<GraphRevisionChanges> {
  const { root, scanRoot, ssh, localGitOptions, isFolderWorkspace } = await resolveGraphTarget(
    host,
    params
  )
  if (isFolderWorkspace) {
    return { ahead: 0, behind: 0, count: 0, paths: [] }
  }
  const subpath = relativePathInsideRoot(root, scanRoot)
  if (subpath === null) {
    throw new Error('Invalid architecture scan root')
  }
  const git = async (args: string[]) => {
    signal?.throwIfAborted()
    const command = ['--literal-pathspecs', ...args]
    if (ssh) {
      return directGit(ssh, root, command, { signal, timeoutMs: 5000 })
    }
    const result = await gitExecFileAsync(command, {
      cwd: root,
      ...localGitOptions,
      signal,
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024
    })
    return result.stdout
  }
  const { commit, head } = params
  const output = await git([
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--name-only',
    '-z',
    commit,
    head,
    '--',
    subpath || '.'
  ])
  const prefix = subpath ? `${subpath}/` : ''
  const paths = output
    .split('\0')
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
    .filter((path) => path && !isGraphArtifact(path))
  if (!paths.length) {
    return { ahead: 0, behind: 0, count: 0, paths: [] }
  }
  const counts = await git(['rev-list', '--left-right', '--count', `${commit}...${head}`, '--'])
  const [ahead, behind] = counts.trim().split(/\s+/).map(Number)
  if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) {
    throw new Error('Invalid revision counts')
  }
  return {
    ahead,
    behind,
    count: paths.length,
    paths: paths.slice(0, 12).map((path) => path.slice(0, 1024))
  }
}
