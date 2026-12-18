// Real Git verifies interrupted removals preserve checkouts changed during teardown.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installRealWorkerThreadChildProcesses } from '../../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import { CheckoutIdentityRefusal } from '../../../../shared/worktree/removal/removal'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { areWorktreePathsEqual } from '../../../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesStrict } from '../../../git/worktrees/catalog/worktree-listing'
import { readCheckoutMarkerState } from '../../../workspaces/removal/worktree-removal-gitdir-identity'
import { interruptedLocalWorktreeRemovalJob } from './runtime-interrupted-local-worktree-removal'

const execFileAsync = promisify(execFile)
installRealWorkerThreadChildProcesses()

let scratchDir = ''

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout
}

async function initRepo(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
  await git(['init', '-q'], path)
  await git(['config', 'user.email', 'removal@example.invalid'], path)
  await git(['config', 'user.name', 'Worktree Removal'], path)
  await git(['config', 'maintenance.auto', 'false'], path)
  await git(['config', 'gc.auto', '0'], path)
  await writeFile(join(path, 'seed.txt'), 'seed\n')
  await git(['add', '-A'], path)
  await git(['commit', '-qm', 'seed'], path)
}

function testRuntimeStore(repoPath: string): RuntimeStore {
  const repo = { id: 'repo', path: repoPath, displayName: 'repo', badgeColor: '', addedAt: 0 }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test store only serves repo/meta/settings lookups used by local removal.
  return Object.assign({} as RuntimeStore, {
    getRepos: () => [repo],
    getRepo: () => repo,
    getWorktreeMeta: () => undefined,
    getSettings: () => ({})
  })
}

beforeEach(async () => {
  scratchDir = await realpath(await mkdtemp(join(tmpdir(), 'mio-interrupted-removal-')))
})

afterEach(async () => {
  await removeTree(scratchDir)
})

it('keeps a checkout committed while an interrupted removal waits for watchers', async () => {
  const repoPath = join(scratchDir, 'repo')
  const worktreePath = join(scratchDir, 'checkout')
  await initRepo(repoPath)
  await git(['worktree', 'add', '-q', '-b', 'feature', worktreePath], repoPath)
  const acceptedHead = (await git(['rev-parse', 'HEAD'], worktreePath)).trim()
  const marker = await readCheckoutMarkerState(worktreePath)
  if (marker.kind !== 'file') {
    throw new Error('expected a linked checkout marker')
  }
  const file = join(worktreePath, 'seed.txt')
  const gateFinishes: boolean[] = []
  let purged = false
  const host: Parameters<typeof interruptedLocalWorktreeRemovalJob>[1] = {
    store: testRuntimeStore(repoPath),
    acquireWatcherRemoval: async () => {
      await writeFile(file, 'new work\n')
      await git(['commit', '-qam', 'new work'], worktreePath)
      return {
        finish: async (removed: boolean) => {
          gateFinishes.push(removed)
        }
      }
    },
    closeWatchers: async () => {},
    preservedBranchCleanup: { preserveHead: (value) => value ?? {}, remember: () => {} },
    purge: () => {
      purged = true
    },
    onRemoved: () => {},
    publish: () => {}
  }
  const job = interruptedLocalWorktreeRemovalJob(
    {
      worktreeId: 'repo::feature',
      repoId: 'repo',
      repoPath,
      worktreePath,
      gitdir: marker.identity,
      branch: 'feature',
      head: acceptedHead,
      force: false,
      deleteBranch: false,
      requestedAt: 1_700_000_000_000
    },
    host
  )

  await expect(job.run(new AbortController().signal)).rejects.toThrow(CheckoutIdentityRefusal)

  expect(await readFile(file, 'utf8')).toBe('new work\n')
  expect(existsSync(worktreePath)).toBe(true)
  expect(
    (await listWorktreesStrict(repoPath)).some((worktree) =>
      areWorktreePathsEqual(worktree.path, worktreePath)
    )
  ).toBe(true)
  expect(gateFinishes).toEqual([false])
  expect(purged).toBe(false)
})
