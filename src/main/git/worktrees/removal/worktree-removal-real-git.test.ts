// Real Git verifies deletion/refusal behavior.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installRealWorkerThreadChildProcesses } from '../../../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'

import { listWorktreesStrict } from '../catalog/worktree-listing'
import {
  removeMissingWorktreeRegistration,
  removePrunableWorktreeRegistration,
  removeWorktree
} from './worktree-removal'
import {
  _queuedWorktreeDeletesForTests,
  runUnderWorktreeDeleteLimit,
  WORKTREE_DELETE_CONCURRENCY
} from './worktree-delete-limit'
import { assertWorktreeCleanForRemoval } from './worktree-removal-preflight'
import { areWorktreePathsEqual } from '../catalog/worktree-path-comparison'
import { isPrunableGitFileWorktree } from '../../../workspaces/removal/worktree-prunable-git-file'
import { removeStaleLocalWorktreeRegistration } from '../../../workspaces/removal/local-worktree-removal-recovery'
import {
  sweepStaleWorktreeTrash,
  WORKTREE_TRASH_DIR_NAME
} from '../../../workspaces/removal/worktree-trash'

const execFileAsync = promisify(execFile)

installRealWorkerThreadChildProcesses()

let scratchDir = ''
let repoPath = ''
let workspaceRoot = ''
let worktreePath = ''

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout
}

// Git prints forward slashes on Windows, so compare parsed paths.
async function isRegistered(path: string): Promise<boolean> {
  return (await listWorktreesStrict(repoPath)).some((worktree) =>
    areWorktreePathsEqual(worktree.path, path)
  )
}

beforeEach(async () => {
  // Canonicalize macOS /var temp paths to match Git's /private/var output.
  scratchDir = await realpath(await mkdtemp(join(tmpdir(), 'mio-worktree-removal-')))
  repoPath = join(scratchDir, 'repo')
  workspaceRoot = join(scratchDir, 'workspaces')
  worktreePath = join(workspaceRoot, 'repo', 'feature')
  await mkdir(repoPath, { recursive: true })
  await mkdir(join(workspaceRoot, 'repo'), { recursive: true })
  await git(['init', '-q'], repoPath)
  await git(['config', 'user.email', 'removal@example.invalid'], repoPath)
  await git(['config', 'user.name', 'Worktree Removal'], repoPath)
  // Disable detached maintenance that could race fixture teardown.
  await git(['config', 'maintenance.auto', 'false'], repoPath)
  await git(['config', 'gc.auto', '0'], repoPath)
  await writeFile(join(repoPath, 'seed.txt'), 'seed\n')
  // Committed before the worktree exists so its branch stays merged and branch cleanup can run.
  await mkdir(join(repoPath, 'node_modules', 'pkg'), { recursive: true })
  await writeFile(join(repoPath, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1\n')
  await git(['add', '-A'], repoPath)
  await git(['commit', '-qm', 'seed'], repoPath)
  await git(['worktree', 'add', '-q', worktreePath, '-b', 'feature'], repoPath)
})

afterEach(async () => {
  await removeTree(scratchDir)
})

describe('worktree removal against the real Git binary', () => {
  it('keeps the checkout when the pre-delete check refuses', async () => {
    await expect(
      removeWorktree(repoPath, worktreePath, true, {
        beforeCheckoutDelete: async () => {
          throw new Error('different checkout')
        }
      })
    ).rejects.toThrow('different checkout')

    expect(existsSync(worktreePath)).toBe(true)
    expect(await isRegistered(worktreePath)).toBe(true)
  })

  it('checks identity only after a queued delete acquires its slot', async () => {
    let releaseSlots!: () => void
    const held = new Promise<void>((resolve) => {
      releaseSlots = resolve
    })
    const holders = Array.from({ length: WORKTREE_DELETE_CONCURRENCY }, () =>
      runUnderWorktreeDeleteLimit(() => held)
    )
    let replaced = false
    const removal = removeWorktree(repoPath, worktreePath, true, {
      beforeCheckoutDelete: async () => {
        if (replaced) {
          throw new Error('different checkout')
        }
      }
    })
    try {
      await vi.waitFor(() => expect(_queuedWorktreeDeletesForTests()).toBe(1))
    } finally {
      // Swapped while the request queued for a slot; always free the slots so a failed wait cannot starve later tests.
      replaced = true
      releaseSlots()
    }
    await Promise.all(holders)

    await expect(removal).rejects.toThrow('different checkout')
    expect(existsSync(worktreePath)).toBe(true)
  })

  it('preserves a branch whose only unmerged commit is empty', async () => {
    await git(['commit', '--allow-empty', '-qm', 'unique empty commit'], worktreePath)
    const head = (await git(['rev-parse', 'HEAD'], worktreePath)).trim()

    const result = await removeWorktree(repoPath, worktreePath, false)

    expect(existsSync(worktreePath)).toBe(false)
    expect(await isRegistered(worktreePath)).toBe(false)
    expect(result).toEqual({
      branchDeleted: false,
      branchDeleteOutcome: 'preserved',
      preservedBranch: { branchName: 'feature', head }
    })
    expect((await git(['rev-parse', 'refs/heads/feature'], repoPath)).trim()).toBe(head)
  })

  it('preserves unmerged commits that cancel out their file changes', async () => {
    await writeFile(join(worktreePath, 'seed.txt'), 'temporary change\n')
    await git(['commit', '-qam', 'change seed'], worktreePath)
    await git(['revert', '--no-edit', 'HEAD'], worktreePath)
    const head = (await git(['rev-parse', 'HEAD'], worktreePath)).trim()

    const result = await removeWorktree(repoPath, worktreePath, false)

    expect(result).toEqual({
      branchDeleted: false,
      branchDeleteOutcome: 'preserved',
      preservedBranch: { branchName: 'feature', head }
    })
    expect((await git(['rev-parse', 'refs/heads/feature'], repoPath)).trim()).toBe(head)
  })

  it('still deletes a squash-merged branch with net file changes', async () => {
    await writeFile(join(worktreePath, 'seed.txt'), 'feature change\n')
    await git(['commit', '-qam', 'change seed'], worktreePath)
    await git(['merge', '--squash', 'feature'], repoPath)
    await git(['commit', '-qm', 'squash feature'], repoPath)

    expect(await removeWorktree(repoPath, worktreePath, false)).toEqual({
      branchDeleted: true,
      branchDeleteOutcome: 'deleted'
    })
    expect(await git(['branch', '--list', 'feature'], repoPath)).toBe('')
  })

  async function addSubmoduleCheckoutWithLocalCommit(): Promise<{
    subWorktreePath: string
    vendorPath: string
    localCommit: string
  }> {
    const emptyCommit = ['-c', 'user.name=o', '-c', 'user.email=o@example.invalid', 'commit']
    const originPath = join(scratchDir, 'origin')
    await mkdir(originPath)
    await git(['init', '-q'], originPath)
    await git([...emptyCommit, '-q', '--allow-empty', '-m', 'origin'], originPath)
    await git(
      ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', originPath, 'vendor'],
      repoPath
    )
    await git(['commit', '-qm', 'add vendor'], repoPath)
    const subWorktreePath = join(workspaceRoot, 'repo', 'with-sub')
    await git(['worktree', 'add', '-q', subWorktreePath, '-b', 'with-sub'], repoPath)
    await git(
      ['-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init'],
      subWorktreePath
    )
    const vendorPath = join(subWorktreePath, 'vendor')
    await git([...emptyCommit, '-q', '--allow-empty', '-m', 'local only'], vendorPath)
    const localCommit = (await git(['rev-parse', 'HEAD'], vendorPath)).trim()
    return { subWorktreePath, vendorPath, localCommit }
  }

  it('preserves a submodule commit until forced deletion', async () => {
    // Force deletion can destroy submodule-only commits; preserve Git's refusal.
    const { subWorktreePath, vendorPath, localCommit } = await addSubmoduleCheckoutWithLocalCommit()
    // Recorded by the parent so its status stays clean.
    await git(['commit', '-qam', 'bump vendor'], subWorktreePath)

    const refusal = await removeWorktree(repoPath, subWorktreePath, false).catch((error) => error)
    expect(refusal).toBeInstanceOf(Error)
    expect(await isRegistered(subWorktreePath)).toBe(true)
    expect((await git(['cat-file', '-t', localCommit], vendorPath)).trim()).toBe('commit')

    await removeWorktree(repoPath, subWorktreePath, true)
    expect(await isRegistered(subWorktreePath)).toBe(false)
  })

  it('names a changed file with a non-ASCII name as written when it refuses a dirty checkout', async () => {
    await writeFile(join(worktreePath, '회의록.md'), 'notes\n')

    await expect(assertWorktreeCleanForRemoval(worktreePath)).rejects.toMatchObject({
      stdout: '?? 회의록.md\n'
    })
  })

  // Builds a ~48k-entry real Git index (>10 MiB of ls-files output), which is slow on Windows runners.
  it('finds a checked-out submodule in an index listing larger than the Git output buffer', async () => {
    const blob = (await git(['hash-object', '-w', 'seed.txt'], worktreePath)).trim()
    const head = (await git(['rev-parse', 'HEAD'], worktreePath)).trim()
    const entries = Array.from(
      { length: 48_000 },
      (_, i) => `100644 ${blob}\t${'nested-directory/'.repeat(12)}file-${i}.txt\n`
    )
    // Sorts last, so the gitlink is only seen after more than 10 MiB of listing.
    entries.push(`160000 ${head}\tzz-vendor\n`)
    const indexInfo = execFileAsync('git', ['update-index', '--index-info'], { cwd: worktreePath })
    indexInfo.child.stdin?.end(entries.join(''))
    await indexInfo
    await mkdir(join(worktreePath, 'zz-vendor', '.git'), { recursive: true })

    await expect(
      assertWorktreeCleanForRemoval(
        worktreePath,
        false,
        {},
        join(repoPath, '.git', 'worktrees', 'feature')
      )
    ).rejects.toThrow('Worktree has uncommitted or untracked changes, and it contains submodules.')
  }, 60_000)

  it('prunes a proven malformed registration while retaining checkout files and its branch', async () => {
    const markerPath = join(worktreePath, '.git')
    const marker = await readFile(markerPath, 'utf8')
    const adminPath = marker.trim().replace(/^gitdir: /, '')
    // Git strips literal "/.git" from admin gitdir entries, even on Windows.
    await writeFile(join(adminPath, 'gitdir'), `${markerPath.replaceAll('\\', '/')}/.git\n`)
    await writeFile(join(worktreePath, 'untracked.txt'), 'keep this work\n')
    // Git derives the row path by stripping one trailing `/.git` from the admin target.
    const row = (await listWorktreesStrict(repoPath)).find((entry) =>
      areWorktreePathsEqual(entry.path, markerPath)
    )
    if (!row) {
      throw new Error('Missing malformed registration')
    }
    expect(await isPrunableGitFileWorktree(row)).toBe(true)

    const result = await removeStaleLocalWorktreeRegistration({
      canonicalWorktreePath: row.path,
      repoPath,
      localWorktreeGitOptions: {},
      registeredWorktree: row,
      deleteBranch: true
    })

    expect(result).toEqual({
      branchDeleted: false,
      branchDeleteOutcome: 'preserved',
      preservedBranch: { branchName: 'feature', head: row.head }
    })
    expect(await readFile(markerPath, 'utf8')).toBe(marker)
    expect(await readFile(join(worktreePath, 'untracked.txt'), 'utf8')).toBe('keep this work\n')
    expect(await git(['rev-parse', 'refs/heads/feature'], repoPath)).toBe(`${row.head}\n`)
    expect(await isRegistered(markerPath)).toBe(false)
    expect(existsSync(adminPath)).toBe(false)
  })

  it('sweeps trash an older release left behind', async () => {
    const stalePath = join(
      workspaceRoot,
      'repo',
      WORKTREE_TRASH_DIR_NAME,
      'wt-1700000000000-deadbeef'
    )
    await mkdir(join(stalePath, 'node_modules'), { recursive: true })

    await sweepStaleWorktreeTrash([workspaceRoot])

    expect(existsSync(stalePath)).toBe(false)
    expect(existsSync(worktreePath)).toBe(true)
  })

  it.skipIf(process.platform === 'win32')(
    'unregisters a dead worktree whose empty directory lost its .git link without pruning sibling unreachable worktrees',
    async () => {
      const otherWorktreePath = join(workspaceRoot, 'repo', 'other-feature')
      await git(['worktree', 'add', '-q', otherWorktreePath, '-b', 'other-feature'], repoPath)
      const otherAdminPath = (await readFile(join(otherWorktreePath, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      await removeTree(otherWorktreePath)

      await removeTree(worktreePath)
      await mkdir(worktreePath, { recursive: true })

      await expect(removeWorktree(repoPath, worktreePath, false)).resolves.toEqual({
        branchDeleted: true,
        branchDeleteOutcome: 'deleted'
      })

      expect(existsSync(worktreePath)).toBe(false)
      expect(await isRegistered(worktreePath)).toBe(false)
      expect(await git(['branch', '--list', 'feature'], repoPath)).toBe('')
      expect(await isRegistered(otherWorktreePath)).toBe(true)
      expect(existsSync(otherAdminPath)).toBe(true)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'unregisters a dead worktree whose non-empty directory lost its .git link while keeping untouched files and unmerged branch',
    async () => {
      await writeFile(join(worktreePath, 'unmerged.txt'), 'unmerged commit\n')
      await git(['add', 'unmerged.txt'], worktreePath)
      await git(['commit', '-qm', 'unmerged commit'], worktreePath)
      const head = (await git(['rev-parse', 'HEAD'], worktreePath)).trim()

      await unlink(join(worktreePath, '.git'))
      await writeFile(join(worktreePath, 'leftover.txt'), 'do not delete\n')

      const result = await removeWorktree(repoPath, worktreePath, false)

      expect(result).toEqual({
        branchDeleted: false,
        branchDeleteOutcome: 'preserved',
        preservedBranch: { branchName: 'feature', head }
      })
      expect(await isRegistered(worktreePath)).toBe(false)
      expect(await readFile(join(worktreePath, 'leftover.txt'), 'utf8')).toBe('do not delete\n')
      expect(await git(['rev-parse', 'refs/heads/feature'], repoPath)).toBe(`${head}\n`)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'still refuses a locked dead worktree whose directory lost its .git link',
    async () => {
      const adminPath = (await readFile(join(worktreePath, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      await git(['worktree', 'lock', '--reason', 'on external drive', worktreePath], repoPath)
      await unlink(join(worktreePath, '.git'))

      await expect(removeWorktree(repoPath, worktreePath, true)).rejects.toThrow(
        /Worktree is locked by Git\..*on external drive/
      )
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(existsSync(adminPath)).toBe(true)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'unregisters a dead worktree whose path is now a symlink without removing the symlink or target',
    async () => {
      const targetDir = join(scratchDir, 'external-target')
      await mkdir(targetDir, { recursive: true })
      await writeFile(join(targetDir, 'keep.txt'), 'important\n')
      await removeTree(worktreePath)
      await symlink(targetDir, worktreePath)

      await expect(removeWorktree(repoPath, worktreePath, false)).resolves.toEqual({
        branchDeleted: true,
        branchDeleteOutcome: 'deleted'
      })

      expect(await isRegistered(worktreePath)).toBe(false)
      expect(existsSync(worktreePath)).toBe(true)
      expect(await readFile(join(targetDir, 'keep.txt'), 'utf8')).toBe('important\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'refuses prunable registration cleanup when another checkout with a .git file occupies the path',
    async () => {
      const otherRepoPath = join(scratchDir, 'other-repo')
      await mkdir(otherRepoPath, { recursive: true })
      await git(['init', '-q'], otherRepoPath)
      await git(['config', 'user.email', 'test@example.invalid'], otherRepoPath)
      await git(['config', 'user.name', 'Test'], otherRepoPath)
      await writeFile(join(otherRepoPath, 'other.txt'), 'other\n')
      await git(['add', '-A'], otherRepoPath)
      await git(['commit', '-qm', 'other'], otherRepoPath)

      const adminPath = (await readFile(join(worktreePath, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      await removeTree(worktreePath)
      await git(['worktree', 'add', '-q', worktreePath, '-b', 'other-branch'], otherRepoPath)

      expect(await removePrunableWorktreeRegistration(repoPath, worktreePath)).toBe('has-marker')
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(existsSync(adminPath)).toBe(true)
      expect(await readFile(join(worktreePath, 'other.txt'), 'utf8')).toBe('other\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'preserves a dead worktree admin submodule store on non-force delete and removes it with force',
    async () => {
      const adminPath = (await readFile(join(worktreePath, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      await mkdir(join(adminPath, 'modules', 'vendor'), { recursive: true })
      await writeFile(join(adminPath, 'modules', 'vendor', 'HEAD'), 'ref: refs/heads/main\n')
      await unlink(join(worktreePath, '.git'))
      await writeFile(join(worktreePath, 'leftover.txt'), 'keep\n')

      await expect(
        removeWorktree(repoPath, worktreePath, false, { forbidAnyMarker: true })
      ).rejects.toThrow(/working trees containing submodules cannot be moved or removed/)
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(existsSync(join(adminPath, 'modules', 'vendor', 'HEAD'))).toBe(true)

      await expect(
        removeWorktree(repoPath, worktreePath, true, { forbidAnyMarker: true })
      ).resolves.toEqual({ branchDeleted: true, branchDeleteOutcome: 'deleted' })
      expect(await isRegistered(worktreePath)).toBe(false)
      expect(await readFile(join(worktreePath, 'leftover.txt'), 'utf8')).toBe('keep\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'refuses a markerless admission if a checkout is restored at the path before removeWorktree runs',
    async () => {
      await writeFile(join(worktreePath, 'important.txt'), 'restored work\n')

      await expect(
        removeWorktree(repoPath, worktreePath, true, { forbidAnyMarker: true })
      ).rejects.toThrow('A different checkout is now at')
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(await readFile(join(worktreePath, 'important.txt'), 'utf8')).toBe('restored work\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'unregisters a dead worktree whose path was replaced by a regular file without deleting that file',
    async () => {
      await removeTree(worktreePath)
      await writeFile(worktreePath, 'regular file\n')

      await expect(removeWorktree(repoPath, worktreePath, false)).resolves.toEqual({
        branchDeleted: true,
        branchDeleteOutcome: 'deleted'
      })
      expect(await isRegistered(worktreePath)).toBe(false)
      expect(await readFile(worktreePath, 'utf8')).toBe('regular file\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'unregisters a dead worktree whose admin gitdir uses a relative backlink path',
    async () => {
      const relativeWorktree = join(workspaceRoot, 'repo', 'relative-feature')
      await git(['config', 'worktree.useRelativePaths', 'true'], repoPath)
      await git(['worktree', 'add', '-q', relativeWorktree, '-b', 'relative-feature'], repoPath)
      const adminPath = (await readFile(join(relativeWorktree, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      const resolvedAdmin = join(relativeWorktree, adminPath)
      const rawBacklink = (await readFile(join(resolvedAdmin, 'gitdir'), 'utf8')).trim()
      expect(rawBacklink.startsWith('..')).toBe(true)

      await unlink(join(relativeWorktree, '.git'))
      await writeFile(join(relativeWorktree, 'keep.txt'), 'relative keep\n')

      await expect(
        removeWorktree(repoPath, relativeWorktree, false, { forbidAnyMarker: true })
      ).resolves.toEqual({ branchDeleted: true, branchDeleteOutcome: 'deleted' })
      expect(await isRegistered(relativeWorktree)).toBe(false)
      expect(existsSync(resolvedAdmin)).toBe(false)
      expect(await readFile(join(relativeWorktree, 'keep.txt'), 'utf8')).toBe('relative keep\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'preserves an admin submodule store on non-force removeMissingWorktreeRegistration and removes it with force',
    async () => {
      const adminPath = (await readFile(join(worktreePath, '.git'), 'utf8'))
        .trim()
        .replace(/^gitdir: /, '')
      await mkdir(join(adminPath, 'modules', 'vendor'), { recursive: true })
      await writeFile(join(adminPath, 'modules', 'vendor', 'HEAD'), 'ref: refs/heads/main\n')
      await removeTree(worktreePath)

      await expect(removeMissingWorktreeRegistration(repoPath, worktreePath)).rejects.toThrow(
        /working trees containing submodules cannot be moved or removed/
      )
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(existsSync(join(adminPath, 'modules', 'vendor', 'HEAD'))).toBe(true)

      await expect(
        removeMissingWorktreeRegistration(repoPath, worktreePath, { force: true })
      ).resolves.toBeUndefined()
      expect(await isRegistered(worktreePath)).toBe(false)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'refuses a markerless removal if a replacement checkout appears during branch cleanup',
    async () => {
      await unlink(join(worktreePath, '.git'))
      await removeTree(worktreePath)
      const branchCleanupModule = await import('./worktree-branch-removal')
      const branchSpy = vi
        .spyOn(branchCleanupModule, 'deleteBranchAfterWorktreeRemoval')
        .mockImplementationOnce(async () => {
          await git(['worktree', 'add', '-q', worktreePath, '-b', 'replacement-branch'], repoPath)
          await writeFile(join(worktreePath, 'replacement.txt'), 'keep\n')
          return {}
        })
      try {
        await expect(
          removeWorktree(repoPath, worktreePath, false, { forbidAnyMarker: true })
        ).rejects.toThrow('A different checkout is now at')
      } finally {
        branchSpy.mockRestore()
      }
      expect(await isRegistered(worktreePath)).toBe(true)
      expect(await readFile(join(worktreePath, 'replacement.txt'), 'utf8')).toBe('keep\n')
    }
  )
})
