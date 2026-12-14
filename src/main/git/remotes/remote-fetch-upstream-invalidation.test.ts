import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GitUpstreamStatus } from '../../../shared/git/status/git-status-types'
import { gitFetch } from './remote'
import { getUpstreamStatus } from '../source-control/upstream/upstream'
import { nativeAndWslGitUpstreamStatusReadOwner } from '../source-control/upstream/git-upstream-status-read-owner'

describe('gitFetch invalidates in-flight upstream status reads', () => {
  const tempPaths: string[] = []

  afterEach(() => {
    for (const path of tempPaths.splice(0)) {
      rmSync(path, { recursive: true, force: true })
    }
  })

  it('starts a fresh upstream read instead of joining one started before fetch', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mio-fetch-invalidation-'))
    tempPaths.push(root)
    const remotePath = join(root, 'remote.git')
    const repoPath = join(root, 'repo')
    execFileSync('git', ['init', '--quiet', '--bare', remotePath])
    execFileSync('git', ['init', '--quiet', '-b', 'main', repoPath])
    const git = (...args: string[]): string =>
      execFileSync('git', args, {
        cwd: repoPath,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    git('config', 'user.name', 'Mio Test')
    git('config', 'user.email', 'mio@example.test')
    git('config', 'commit.gpgSign', 'false')
    git('remote', 'add', 'origin', remotePath)
    writeFileSync(join(repoPath, 'a.txt'), 'base\n')
    git('add', 'a.txt')
    git('commit', '--quiet', '-m', 'base')
    git('push', '--quiet', '-u', 'origin', 'main')

    let resolveStaleRead: ((status: GitUpstreamStatus) => void) | undefined
    const staleRead = new Promise<GitUpstreamStatus>((resolve) => {
      resolveStaleRead = resolve
    })
    const seededRead = nativeAndWslGitUpstreamStatusReadOwner.read(
      { kind: 'native' },
      repoPath,
      undefined,
      () => staleRead
    )

    await gitFetch(repoPath)
    const freshRead = getUpstreamStatus(repoPath)

    resolveStaleRead?.({ hasUpstream: false, ahead: 0, behind: 0 })
    expect(await seededRead).toMatchObject({ hasUpstream: false })
    expect(await freshRead).toMatchObject({ hasUpstream: true, ahead: 0, behind: 0 })
  })
})
