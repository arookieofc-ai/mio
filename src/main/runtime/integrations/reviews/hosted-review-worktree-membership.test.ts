import { mkdtemp, realpath, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { Repo } from '../../../../shared/repository/repo-types'
import { removeTempDirs } from '../../../../shared/testing/remove-temp-dirs.test-support'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { assertWorktreeBelongsToLiveGitListing } from './hosted-review-worktree-membership'

it('refuses a replaced checkout even while Git retains its old worktree registration', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'mio-review-')))
  const path = join(root, 'project')
  const checkout = join(root, 'checkout')
  const repo: Repo = {
    id: 'project',
    displayName: 'project',
    badgeColor: '',
    addedAt: 0,
    path,
    executionHostId: 'runtime:owner'
  }
  const verify = () => assertWorktreeBelongsToLiveGitListing(repo, checkout, undefined)
  const git = (...args: string[]) => gitExecFileAsync(args, { cwd: root })
  try {
    await git('init', '--quiet', path)
    await git('-C', path, 'config', 'core.hooksPath', join(root, 'no-hooks'))
    await git(
      '-C',
      path,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--no-gpg-sign',
      '--allow-empty',
      '-m',
      'base'
    )
    await git('-C', path, 'worktree', 'add', '--detach', checkout)
    await verify()
    await rename(checkout, join(root, 'moved'))
    await expect(verify()).rejects.toThrow('Access denied')
    await git('init', '--quiet', checkout)
    await expect(verify()).rejects.toThrow('Access denied')
  } finally {
    await removeTempDirs([root])
  }
})
