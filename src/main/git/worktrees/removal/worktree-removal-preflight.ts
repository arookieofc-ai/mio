import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveWorktreeHostPath } from '../../../../shared/git/metadata/git-metadata-path'
import { isWorktreePathMissing } from '../../../workspaces/removal/worktree-removal-safety'
import {
  SUBMODULE_DIRTY_REMOVAL_DETAIL,
  SUBMODULE_REMOVAL_REFUSAL
} from '../../../../shared/worktree/removal/removal'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import type { GitExecOptions } from '../../command-runner/git-exec-options'
import { resolveGitDir } from '../../source-control/resolve-git-dir'
import { isAtOrInsideLink } from '../../../../shared/git/paths/git-shared-link-rows'
import type {
  GitWorktreeExecOptions,
  WorktreeRemovalPreflightOptions
} from '../worktree-operation-options'
import {
  WORKTREE_REMOVAL_PREFLIGHT_TIMEOUT_MS,
  getErrorCode,
  gitExecOptions
} from '../worktree-operation-options'
import { hasWorktreeAtRiskLocalFiles } from '../../../../shared/worktree/removal/at-risk-local-files'
import { forEachWithConcurrency } from '../../../../shared/concurrency/map-with-concurrency'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import { readWorktreeAtRiskLocalFiles } from './worktree-at-risk-local-files'
import {
  SUBMODULE_CHECK_CONCURRENCY,
  hasUnpushedLocalCommits,
  readGitlinkPaths,
  readWorktreeSubmodules
} from './worktree-submodule-repositories'

export async function assertWorktreeCleanForRemoval(
  worktreePath: string,
  force = false,
  options: WorktreeRemovalPreflightOptions = {},
  adminDirectory?: string
): Promise<void> {
  const { ignoredUntrackedPaths = [], discardSubmoduleWork = false, ...gitOptions } = options
  if (force && discardSubmoduleWork) {
    return
  }

  const hostWorktreePath = resolveWorktreeHostPath(worktreePath, gitOptions) ?? worktreePath
  const bound = adminDirectory
    ? { env: { ...process.env, GIT_DIR: join(worktreePath, '.git'), GIT_WORK_TREE: worktreePath } }
    : {}
  const execution: GitExecOptions = {
    ...gitExecOptions(worktreePath, gitOptions),
    ...bound,
    timeout: gitOptions.timeout ?? WORKTREE_REMOVAL_PREFLIGHT_TIMEOUT_MS
  }
  if (force) {
    let gitDir: string | undefined
    let hasSubmodule: boolean
    try {
      gitDir = adminDirectory ?? (await resolveGitDir(worktreePath, gitOptions))
      hasSubmodule = await containsSubmoduleCheckout(hostWorktreePath, execution, gitDir)
    } catch (error) {
      if (execution.signal?.aborted) {
        throw error
      }
      if (gitDir) {
        try {
          await lstat(gitDir)
        } catch (statError) {
          if (getErrorCode(statError) === 'ENOENT') {
            throw statError
          }
        }
      }
      throw new Error(SUBMODULE_REMOVAL_REFUSAL)
    }
    const hostExecution: GitExecOptions = {
      ...gitExecOptions(worktreePath, gitOptions),
      timeout: gitOptions.timeout ?? WORKTREE_REMOVAL_PREFLIGHT_TIMEOUT_MS
    }
    if (
      hasSubmodule &&
      !(await canForceRemoveWorktreeSubmodules(hostWorktreePath, gitDir, hostExecution))
    ) {
      throw new Error(SUBMODULE_REMOVAL_REFUSAL)
    }
    return
  }
  // Native Windows deletion bypasses Git, so Git's refusal must hold here, before any status read.
  if (
    adminDirectory &&
    (await containsSubmoduleCheckout(worktreePath, execution, adminDirectory))
  ) {
    throw new Error(SUBMODULE_DIRTY_REMOVAL_DETAIL)
  }
  // Windows refused above; elsewhere Git re-checks on delete, so a failed probe leaves the decision to Git.
  const hasSubmoduleCheckout = async (): Promise<boolean> =>
    !adminDirectory &&
    containsSubmoduleCheckout(
      hostWorktreePath,
      execution,
      await resolveGitDir(worktreePath, gitOptions)
    ).catch(() => false)
  const useNullTerminatedStatus = ignoredUntrackedPaths.length > 0
  const { stdout } = await gitExecFileAsync(
    [
      '-c',
      'core.quotePath=false',
      'status',
      '--porcelain',
      ...(useNullTerminatedStatus ? ['-z'] : []),
      '--untracked-files=all',
      // User ignore-submodules config must not hide edits from the dirty check.
      '--ignore-submodules=none'
    ],
    execution
  )
  // Use the same entries for the verdict and the error message.
  const blockingEntries = useNullTerminatedStatus
    ? getBlockingUntrackedStatusEntries(stdout, ignoredUntrackedPaths)
    : null
  if (blockingEntries ? blockingEntries.length === 0 : !stdout.trim()) {
    if (!adminDirectory) {
      const gitDir = await resolveGitDir(worktreePath, gitOptions)
      if (
        (await containsSubmoduleCheckout(hostWorktreePath, execution, gitDir).catch(() => false)) &&
        !(await canForceRemoveWorktreeSubmodules(hostWorktreePath, gitDir, execution))
      ) {
        throw new Error(SUBMODULE_REMOVAL_REFUSAL)
      }
    }
    return
  }

  const blockingStatus = blockingEntries ? blockingEntries.join('\n') : stdout
  if (await hasSubmoduleCheckout()) {
    // Force Delete also destroys submodule-only commits; put that detail before stdout for the formatter.
    throw new Error(`${SUBMODULE_DIRTY_REMOVAL_DETAIL}\n${blockingStatus.trim()}`)
  }

  // Render filtered entries without raw NULs or tolerated shared links.
  throw Object.assign(new Error('Worktree has uncommitted or untracked changes.'), {
    stdout: blockingStatus
  })
}

/** True only when force loses no submodule work: clean checkouts without at-risk ignored files, and no unpushed commits. */
async function canForceRemoveWorktreeSubmodules(
  hostWorktreePath: string,
  adminDirectory: string,
  execution: GitExecOptions
): Promise<boolean> {
  const refused = new AbortController()
  const signal = AbortSignal.any([
    refused.signal,
    AbortSignal.timeout(WORKTREE_REMOVAL_PREFLIGHT_TIMEOUT_MS),
    ...(execution.signal ? [execution.signal] : [])
  ])
  const bounded = { ...execution, signal }
  const losesNoWork = async (): Promise<boolean> => {
    const submodules = await readWorktreeSubmodules(hostWorktreePath, adminDirectory, bounded)
    if (!submodules) {
      return false
    }
    const checks = [
      ...submodules.checkouts.map(
        (checkout) => () => hasSubmoduleCheckoutLocalWork(checkout, bounded)
      ),
      ...[...submodules.repositories].map(
        (repository) => () => hasUnpushedLocalCommits(repository, bounded)
      )
    ]
    await forEachWithConcurrency(checks, SUBMODULE_CHECK_CONCURRENCY, async (losesWork) => {
      if (!signal.aborted && (await losesWork())) {
        refused.abort()
      }
    })
    return !signal.aborted
  }
  try {
    return await waitForPromiseWithSignal(losesNoWork(), signal)
  } catch {
    return false
  } finally {
    refused.abort()
  }
}

function readCheckoutStatus(execution: GitExecOptions) {
  return gitExecFileAsync(
    [
      'status',
      '--porcelain',
      '--untracked-files=normal',
      '--no-renames',
      '--ignore-submodules=none'
    ],
    execution
  )
}

export async function recheckSubmoduleCheckoutBeforeForce(
  worktreePath: string,
  options: GitWorktreeExecOptions
): Promise<boolean> {
  const hostPath = resolveWorktreeHostPath(worktreePath, options) ?? worktreePath
  const execution = {
    ...gitExecOptions(worktreePath, options),
    timeout: options.timeout ?? WORKTREE_REMOVAL_PREFLIGHT_TIMEOUT_MS
  }
  const gitDir = await resolveGitDir(worktreePath, options)
  if (!(await canForceRemoveWorktreeSubmodules(hostPath, gitDir, execution))) {
    return false
  }
  // Check the parent last to catch gitlinks moved during the submodule scan.
  const status = await readCheckoutStatus(execution).catch(() => null)
  return status !== null && !status.stdout.trim()
}

async function hasSubmoduleCheckoutLocalWork(
  checkout: string,
  execution: GitExecOptions
): Promise<boolean> {
  const { stdout } = await readCheckoutStatus({ ...execution, cwd: checkout })
  if (stdout.trim()) {
    return true
  }
  const ignoredFiles = await readWorktreeAtRiskLocalFiles({
    worktreePath: checkout,
    mainCheckoutPath: null,
    gitOptions: {
      wslDistro: execution.wslDistro,
      signal: execution.signal,
      admissionTier: execution.admissionTier
    }
  })
  return hasWorktreeAtRiskLocalFiles(ignoredFiles)
}

/** Git own refusal test: submodule repositories under the admin directory, or a gitlink checked out. */
async function containsSubmoduleCheckout(
  hostWorktreePath: string,
  execution: GitExecOptions,
  adminDirectory: string | null
): Promise<boolean> {
  if (adminDirectory && !(await isWorktreePathMissing(join(adminDirectory, 'modules')))) {
    return true
  }
  for (const gitlink of await readGitlinkPaths(execution)) {
    if (!(await isWorktreePathMissing(join(hostWorktreePath, gitlink, '.git')))) {
      return true
    }
  }
  return false
}

/** Exclude only the untracked shared links tolerated by the caller. */
function getBlockingUntrackedStatusEntries(
  status: string,
  ignoredUntrackedPaths: readonly string[]
): string[] {
  const ignored = ignoredUntrackedPaths
    .map((entry) =>
      entry
        .trim()
        .replace(/^[\\/]+/, '')
        .replace(/\\/g, '/')
    )
    .filter((entry) => entry && !entry.split('/').includes('..'))
  return status
    .split('\0')
    .filter(Boolean)
    .filter((entry) => !entry.startsWith('?? ') || !isAtOrInsideLink(entry.slice(3), ignored))
}
