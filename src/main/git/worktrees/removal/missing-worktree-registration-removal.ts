import { randomUUID } from 'node:crypto'
import { lstat, rename, rmdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../shared/concurrency/abort-signal-reason'
import { removeTree } from '../../../../shared/file-write/windows-transient-lock-removal'
import {
  isMissingGitAdminEntry,
  readGitAdminFile,
  type GitAdminReadOptions
} from '../../../../shared/git/metadata/git-common-directory'
import { resolveGitMetadataPath } from '../../../../shared/git/metadata/git-metadata-path'
import { findLinkedWorktreeGitDirectory } from '../../../../shared/git/worktrees/git-worktree-admin'
import {
  SUBMODULE_REMOVAL_REFUSAL,
  createLockedWorktreeRemovalError
} from '../../../../shared/worktree/removal/removal'
import { parseWslPath } from '../../../wsl/filesystem/unc-path-access'
import { translateWslOutputPath } from '../../command-runner/host-routing/wsl-path-translation'
import { getLocalWorktreePathAccess } from '../../../workspaces/removal/local-worktree-filesystem'
import { isWorktreePathMissing } from '../../../workspaces/removal/worktree-removal-safety'
import { listWorktreesStrict } from '../catalog/worktree-listing'
import { areWorktreePathsEqual } from '../catalog/worktree-path-comparison'
import { bumpWorktreeScanGeneration } from '../catalog/worktree-scan-cache'
import { invalidateSparseCheckoutState } from '../sparse-checkout/worktree-sparse-checkout-cache'
import type { GitWorktreeExecOptions } from '../worktree-operation-options'

export function buildWorktreeAdminOptions(
  repoPath: string,
  options: GitWorktreeExecOptions
): { wslRepo: ReturnType<typeof parseWslPath>; adminOptions: GitAdminReadOptions } {
  const wslRepo = parseWslPath(repoPath)
  const wslDistro = wslRepo?.distro ?? options.wslDistro
  return {
    wslRepo,
    adminOptions: {
      ...(wslDistro ? { wslDistro } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(wslDistro
        ? {
            translateGuestPath: (linuxPath: string) =>
              translateWslOutputPath(linuxPath, repoPath, options)
          }
        : {})
    }
  }
}

export async function resolveLinkedWorktreeAdminDir(
  repoPath: string,
  worktreePath: string,
  options: GitWorktreeExecOptions
): Promise<{
  adminDir: string | null
  adminOptions: GitAdminReadOptions
}> {
  const { wslRepo, adminOptions } = buildWorktreeAdminOptions(repoPath, options)
  let adminDir = await findLinkedWorktreeGitDirectory(repoPath, worktreePath, adminOptions)
  // A direct cold-start call on a Windows-drive WSL repo may run before the distro's automount root is settled;
  // listing settles it via Git routing without importing a blocking helper here.
  if (!adminDir && !wslRepo && options.wslDistro && process.platform === 'win32') {
    const listed = await listWorktreesStrict(repoPath, options)
    if (!listed.some((row) => areWorktreePathsEqual(row.path, worktreePath))) {
      return { adminDir: null, adminOptions }
    }
    adminDir = await findLinkedWorktreeGitDirectory(repoPath, worktreePath, adminOptions)
  }
  return { adminDir, adminOptions }
}

export async function assertWorktreeAdminUnlocked(
  adminDir: string,
  signal?: AbortSignal
): Promise<void> {
  const lockedPath = join(adminDir, 'locked')
  try {
    await waitForPromiseWithSignal(lstat(lockedPath), signal)
  } catch (error) {
    if (isMissingGitAdminEntry(error)) {
      return
    }
    throw error
  }
  const reason = (await readGitAdminFile(lockedPath, signal).catch(() => null))?.trim()
  throw createLockedWorktreeRemovalError(reason || undefined)
}

export async function assertWorktreeAdminHasNoSubmodules(
  adminDir: string,
  force: boolean,
  signal?: AbortSignal
): Promise<void> {
  if (force) {
    return
  }
  try {
    await waitForPromiseWithSignal(lstat(join(adminDir, 'modules')), signal)
  } catch (error) {
    if (isMissingGitAdminEntry(error)) {
      return
    }
    throw error
  }
  throw new Error(SUBMODULE_REMOVAL_REFUSAL)
}

async function linkedWorktreeAdminMatchesPath(
  adminDir: string,
  worktreePath: string,
  options: GitAdminReadOptions,
  relativeBaseDir = adminDir
): Promise<boolean> {
  const gitdir = await readGitAdminFile(join(adminDir, 'gitdir'), options.signal)
  const target = gitdir && resolveGitMetadataPath(relativeBaseDir, gitdir, options)
  return (
    !!target && basename(target) === '.git' && areWorktreePathsEqual(dirname(target), worktreePath)
  )
}

export async function stageAndDisposeLinkedWorktreeAdminDir(args: {
  repoPath: string
  worktreePath: string
  adminDir: string
  adminOptions: GitAdminReadOptions
  options: GitWorktreeExecOptions
  force: boolean
  verifyPathMissing: () => Promise<void>
  verifyAfterStage?: () => Promise<void>
}): Promise<void> {
  const {
    repoPath,
    worktreePath,
    adminDir,
    adminOptions,
    options,
    force,
    verifyPathMissing,
    verifyAfterStage
  } = args
  await verifyPathMissing()
  if (!(await linkedWorktreeAdminMatchesPath(adminDir, worktreePath, adminOptions))) {
    throw new Error(
      `Worktree registration changed during deletion: ${worktreePath}. Retry deletion.`
    )
  }
  await assertWorktreeAdminUnlocked(adminDir, options.signal)
  await assertWorktreeAdminHasNoSubmodules(adminDir, force, options.signal)
  throwIfSignalAborted(options.signal)

  const worktreesAdminParent = dirname(adminDir)
  // Stage outside `worktrees/` so Git no longer lists it while we re-verify and dispose the private copy.
  const stagedDir = join(dirname(worktreesAdminParent), `.mio-pruning-worktree-${randomUUID()}`)
  try {
    await rename(adminDir, stagedDir)
  } catch (error) {
    if (isMissingGitAdminEntry(error)) {
      return
    }
    throw error
  }
  try {
    await verifyAfterStage?.()
    if (!(await linkedWorktreeAdminMatchesPath(stagedDir, worktreePath, adminOptions, adminDir))) {
      throw new Error(
        `Worktree registration changed during deletion: ${worktreePath}. Retry deletion.`
      )
    }
    await assertWorktreeAdminUnlocked(stagedDir, options.signal)
    await assertWorktreeAdminHasNoSubmodules(stagedDir, force, options.signal)
    await verifyPathMissing()
  } catch (error) {
    // A concurrent checkout, repair, lock, or submodule appeared: put the admin entry back untouched.
    await rename(stagedDir, adminDir).catch(() => {})
    throw error
  }
  await removeTree(stagedDir, { signal: options.signal })
  await rmdir(worktreesAdminParent).catch(() => {})
  invalidateSparseCheckoutState(repoPath, worktreePath)
  bumpWorktreeScanGeneration(repoPath)
}

export async function verifyRegistrationRemovedFromGit(
  repoPath: string,
  worktreePath: string,
  options: GitWorktreeExecOptions
): Promise<void> {
  if (
    (await listWorktreesStrict(repoPath, { ...options, includeCreatePreparations: true })).some(
      (row) => areWorktreePathsEqual(row.path, worktreePath)
    )
  ) {
    throw new Error(`Git still reports the worktree registration after cleanup: ${worktreePath}`)
  }
}

/** Unregisters one missing worktree by removing only its admin directory, never touching files at worktreePath. */
export async function removeMissingWorktreeRegistration(
  repoPath: string,
  worktreePath: string,
  options: GitWorktreeExecOptions & { force?: boolean } = {}
): Promise<void> {
  const { adminDir, adminOptions } = await resolveLinkedWorktreeAdminDir(
    repoPath,
    worktreePath,
    options
  )
  if (adminDir) {
    await assertWorktreeAdminUnlocked(adminDir, options.signal)
    const access = getLocalWorktreePathAccess(options, worktreePath)
    await stageAndDisposeLinkedWorktreeAdminDir({
      repoPath,
      worktreePath,
      adminDir,
      adminOptions,
      options,
      force: options.force === true,
      verifyPathMissing: async () => {
        if (!(await isWorktreePathMissing(worktreePath, access.statPath))) {
          throw new Error(
            `Worktree path appeared during deletion: ${worktreePath}. Retry deletion.`
          )
        }
      }
    })
  }
  await verifyRegistrationRemovedFromGit(repoPath, worktreePath, options)
}
