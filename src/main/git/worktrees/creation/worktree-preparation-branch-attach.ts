import { windowsLongPathGitArgs } from '../../../../shared/git/compatibility/windows-long-path-git-args'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { gitExecOptions, type AddWorktreeOptions } from '../worktree-operation-options'

/**
 * Attach a new branch at targetHead without re-scanning the already-materialized tree.
 * Delegates post-checkout hook discovery/execution to `git hook run --ignore-missing` (Git >= 2.36)
 * so `~` hooksPath, worktreeConfig, Windows `.exe` hooks, and config-defined hooks all work.
 */
export async function attachPreparedBranch(
  worktreePath: string,
  branch: string,
  targetHead: string,
  canUseGitHookRun: boolean,
  options: AddWorktreeOptions
): Promise<void> {
  // Peel explicitly so a tag named after the full commit hex cannot redirect checkout/branch creation.
  const targetCommit = `${targetHead}^{commit}`
  if (!canUseGitHookRun) {
    await gitExecFileAsync(
      [
        ...windowsLongPathGitArgs(worktreePath),
        'checkout',
        '--no-track',
        '-b',
        branch,
        targetCommit
      ],
      gitExecOptions(worktreePath, options)
    )
    return
  }

  // `git branch --no-track` validates the ref name and atomically refuses an existing branch.
  await gitExecFileAsync(
    [...windowsLongPathGitArgs(worktreePath), 'branch', '--no-track', '--', branch, targetCommit],
    gitExecOptions(worktreePath, options)
  )
  try {
    await gitExecFileAsync(
      [
        ...windowsLongPathGitArgs(worktreePath),
        'symbolic-ref',
        '-m',
        `checkout: moving from ${targetHead} to ${branch}`,
        'HEAD',
        `refs/heads/${branch}`
      ],
      gitExecOptions(worktreePath, options)
    )
  } catch (error) {
    // Delete the just-created detached branch (guarded by targetHead) so fallback `worktree add -b` does not collide.
    await gitExecFileAsync(
      [
        ...windowsLongPathGitArgs(worktreePath),
        'update-ref',
        '-d',
        `refs/heads/${branch}`,
        targetHead
      ],
      gitExecOptions(worktreePath, { ...options, signal: undefined })
    ).catch(() => {})
    throw error
  }

  // Pass null old-OID to match native `git worktree add` for a brand-new checkout; propagate hook failures/aborts.
  const nullOid = '0'.repeat(targetHead.length)
  await gitExecFileAsync(
    [
      ...windowsLongPathGitArgs(worktreePath),
      'hook',
      'run',
      '--ignore-missing',
      'post-checkout',
      '--',
      nullOid,
      targetHead,
      '1'
    ],
    gitExecOptions(worktreePath, options)
  )
}
