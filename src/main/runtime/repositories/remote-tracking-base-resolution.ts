import { isSafeGitRefName } from '../../../shared/git/status/git-status-upstream-ref'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import type { LocalGitExecOptions } from '../../git/refs/resolution/repo-default-base-ref'
import type { RemoteTrackingBase } from './runtime-remote-fetch-controller'

export async function resolveRemoteTrackingBase(
  repoPath: string,
  baseBranch: string,
  gitOptions: LocalGitExecOptions = {}
): Promise<RemoteTrackingBase | null> {
  const remoteRefPrefix = 'refs/remotes/'
  if (baseBranch.startsWith('refs/') && !baseBranch.startsWith(remoteRefPrefix)) {
    return null
  }
  const shortBaseBranch = baseBranch.startsWith(remoteRefPrefix)
    ? baseBranch.slice(remoteRefPrefix.length)
    : baseBranch
  // A remote-tracking base needs both a configured remote and a branch component.
  if (
    shortBaseBranch.indexOf('/') <= 0 ||
    shortBaseBranch.endsWith('/') ||
    !isSafeGitRefName(`${remoteRefPrefix}${shortBaseBranch}`)
  ) {
    return null
  }
  let remotes: string[]
  try {
    const { stdout } = await gitExecFileAsync(['remote'], { cwd: repoPath, ...gitOptions })
    remotes = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return null
  }
  const remote = remotes
    .filter((candidate) => shortBaseBranch.startsWith(`${candidate}/`))
    .sort((a, b) => b.length - a.length)[0]
  if (!remote) {
    return null
  }
  const branch = shortBaseBranch.slice(remote.length + 1)
  if (!branch) {
    return null
  }
  return {
    remote,
    branch,
    ref: `refs/remotes/${remote}/${branch}`,
    base: `${remote}/${branch}`
  }
}
