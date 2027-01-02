import { symlinkWorktreePath } from './worktree-link-creation'
export { worktreeSymlinkTypeCandidates } from './worktree-link-creation'
import { mkdir, stat, lstat, unlink, readlink, realpath } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  canCloneWithApfs,
  canCloneWithLinuxReflink,
  defaultApfsCloneDeps,
  sharedDarwinFilesystemCache,
  tryCloneWorktreePathWithApfs,
  tryCloneWorktreePathWithLinuxReflink,
  type ApfsCloneDeps,
  type DarwinFilesystemCache
} from './worktree-apfs-clone'
import {
  createWorktreeCopyBudgetTracker,
  type SkippedWorktreeCopyPath,
  type WorktreeCopyBudget
} from './worktree-include-copy-budget'
import { getSafeRelativePath } from '../../../git/worktrees/content-paths/worktree-symlink-detection'
import { isNonNullObject } from '../../../../shared/validation/is-record'
import { copyPath } from '../../../../shared/copy-path'

type WorktreeLinkedPathOptions = {
  platform?: NodeJS.Platform
  cloneWorktreePath?: (source: string, target: string, sourceIsDirectory: boolean) => Promise<void>
  apfsCloneDeps?: ApfsCloneDeps
  copyBudget?: WorktreeCopyBudget
}

// link prefers APFS clone then symlink; copy requires independent content; share always links so one install serves all worktrees.
type WorktreeMaterializeMode = 'link' | 'copy' | 'share'

async function copyWorktreePath(source: string, target: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true })
  // Preserve targets created by racing processes after preflight.
  await copyPath(source, target, { recursive: true, force: false, errorOnExist: false })
}

/** Predicted clone failed and a real-copy fallback would exceed the byte budget. */
class WorktreeCopyBudgetFallbackError extends Error {
  constructor(target: string) {
    super(`APFS clone failed and a real copy of "${target}" would exceed the copy budget`)
    this.name = 'WorktreeCopyBudgetFallbackError'
  }
}

async function createWorktreeLinkedPath(
  source: string,
  copySource: string,
  target: string,
  sourceIsDirectory: boolean,
  sourceIsSymbolicLink: boolean,
  mode: WorktreeMaterializeMode,
  options: WorktreeLinkedPathOptions,
  apfsFilesystemCache: DarwinFilesystemCache,
  predictedCopyOnWrite: boolean,
  realCopyFallbackAllowed: () => boolean,
  worktreePath: string
): Promise<void> {
  if (
    mode !== 'share' &&
    options.platform === 'darwin' &&
    (!sourceIsSymbolicLink || mode === 'copy')
  ) {
    if (
      await tryCloneWorktreePathWithApfs(
        copySource,
        target,
        sourceIsDirectory,
        options.cloneWorktreePath,
        options.apfsCloneDeps ?? defaultApfsCloneDeps,
        apfsFilesystemCache
      )
    ) {
      return
    }
    // Whenever the probe predicted CoW (skipping byte charges), bill the real-copy fallback even on ApfsCloneUnavailableError.
    if (mode === 'copy' && predictedCopyOnWrite && !realCopyFallbackAllowed()) {
      throw new WorktreeCopyBudgetFallbackError(target)
    }
  }
  if (
    mode === 'copy' &&
    options.platform === 'linux' &&
    !options.cloneWorktreePath &&
    predictedCopyOnWrite
  ) {
    if (await tryCloneWorktreePathWithLinuxReflink(copySource, target, worktreePath)) {
      return
    }
    if (!realCopyFallbackAllowed()) {
      throw new WorktreeCopyBudgetFallbackError(target)
    }
  }
  if (mode === 'copy') {
    await copyWorktreePath(copySource, target)
    return
  }
  await symlinkWorktreePath(source, target, sourceIsDirectory, options.platform ?? process.platform)
}

/** Probe copy-on-write eligibility without writing, so clone bytes can remain uncharged. */
async function copyIsCopyOnWrite(
  source: string,
  worktreePath: string,
  options: WorktreeLinkedPathOptions,
  apfsFilesystemCache: DarwinFilesystemCache
): Promise<boolean> {
  if (options.platform === 'linux') {
    return !options.cloneWorktreePath && canCloneWithLinuxReflink(source, worktreePath)
  }
  if (options.platform !== 'darwin') {
    return false
  }
  // Injected clones avoid host-dependent filesystem probes in tests.
  return options.cloneWorktreePath
    ? true
    : canCloneWithApfs(
        source,
        worktreePath,
        options.apfsCloneDeps ?? defaultApfsCloneDeps,
        apfsFilesystemCache
      )
}

async function targetExists(target: string): Promise<boolean> {
  try {
    // lstat preserves even broken preexisting symlinks.
    await lstat(target)
    return true
  } catch {
    return false
  }
}

async function materializeWorktreePaths(
  primaryPath: string,
  worktreePath: string,
  paths: readonly string[],
  mode: WorktreeMaterializeMode,
  options: WorktreeLinkedPathOptions = {}
): Promise<SkippedWorktreeCopyPath[]> {
  const effectiveOptions = { platform: process.platform, ...options }
  // Reuse the process-wide volume probe cache for default deps; isolate custom test deps.
  const apfsFilesystemCache: DarwinFilesystemCache = options.apfsCloneDeps
    ? new Map()
    : sharedDarwinFilesystemCache
  const copyBudget = createWorktreeCopyBudgetTracker(options.copyBudget)
  const skipped: SkippedWorktreeCopyPath[] = []

  for (const rawPath of paths) {
    const safePath = getSafeRelativePath(rawPath)
    if (!safePath.safe) {
      console.warn(`[worktree-symlinks] Skipping unsafe path "${rawPath}"`)
      continue
    }

    const source = resolve(primaryPath, safePath.rel)
    const target = resolve(worktreePath, safePath.rel)

    let sourceIsDirectory = false
    let sourceIsSymbolicLink = false
    try {
      sourceIsSymbolicLink = (await lstat(source)).isSymbolicLink()
      const s = await stat(source)
      sourceIsDirectory = s.isDirectory()
    } catch {
      // Missing source is normal on fresh clones; do not leave a dangling link.
      continue
    }

    if (await targetExists(target)) {
      continue
    }

    // Copy-mode entries must own their content; dereference top-level symlinks so edits cannot reach shared targets.
    let copySource = source
    let bytesAreCopied = true
    let measuredBytes = 0
    if (mode === 'copy') {
      try {
        if (sourceIsSymbolicLink) {
          copySource = await realpath(source)
        }
        // Clones incur entry work without byte-copy cost; charge only actual byte-for-byte copying.
        bytesAreCopied = !(await copyIsCopyOnWrite(
          copySource,
          worktreePath,
          effectiveOptions,
          apfsFilesystemCache
        ))
        const verdict = await copyBudget.admit(copySource, { bytesAreCopied })
        if (!verdict.withinBudget) {
          // Refuse before copying: fs.cp cannot cancel mid-copy and would leave partial content.
          skipped.push({ path: safePath.rel, reason: verdict.reason })
          console.warn(
            `[worktree-symlinks] Skipping "${safePath.rel}": copy exceeds the worktree copy budget (${verdict.reason})`
          )
          continue
        }
        measuredBytes = verdict.bytes
      } catch (error) {
        console.error(`[worktree-symlinks] Failed to size "${safePath.rel}" (${source}):`, error)
        continue
      }
    }

    try {
      await createWorktreeLinkedPath(
        source,
        copySource,
        target,
        sourceIsDirectory,
        sourceIsSymbolicLink,
        mode,
        effectiveOptions,
        apfsFilesystemCache,
        !bytesAreCopied,
        () => bytesAreCopied || copyBudget.chargeBytes(measuredBytes),
        worktreePath
      )
    } catch (error) {
      if (error instanceof WorktreeCopyBudgetFallbackError) {
        // Failed directory clones can leave reserved contents; file clone publication leaves no partial target.
        skipped.push({
          path: safePath.rel,
          reason: 'bytes',
          ...(sourceIsDirectory ? { mayBePartial: true } : {})
        })
        console.warn(`[worktree-symlinks] Skipping "${safePath.rel}": ${error.message}`)
        continue
      }
      console.error(
        `[worktree-symlinks] Failed to link "${safePath.rel}" (${source} -> ${target}):`,
        error
      )
    }
  }
  return skipped
}

export async function createWorktreeLinkedPaths(
  primaryPath: string,
  worktreePath: string,
  paths: readonly string[],
  options: WorktreeLinkedPathOptions = {}
): Promise<void> {
  await materializeWorktreePaths(primaryPath, worktreePath, paths, 'link', options)
}

/** Copy includes independently, isolate per-path failures, and report budget refusals to the creator. */
export async function createWorktreeCopiedPaths(
  primaryPath: string,
  worktreePath: string,
  paths: readonly string[],
  options: WorktreeLinkedPathOptions = {}
): Promise<SkippedWorktreeCopyPath[]> {
  return await materializeWorktreePaths(primaryPath, worktreePath, paths, 'copy', options)
}

/** Shared directories always link; cloning would defeat one-install-for-all dependency sharing. */
export async function createWorktreeSharedPaths(
  primaryPath: string,
  worktreePath: string,
  paths: readonly string[],
  options: WorktreeLinkedPathOptions = {}
): Promise<void> {
  await materializeWorktreePaths(primaryPath, worktreePath, paths, 'share', options)
}

type RemovedWorktreeLink = { path: string; linkText: string; toDirectory: boolean }

export async function removeWorktreeLinkedPaths(
  worktreePath: string,
  paths: readonly string[]
): Promise<RemovedWorktreeLink[]> {
  const removed: RemovedWorktreeLink[] = []
  for (const rawPath of paths) {
    const safePath = getSafeRelativePath(rawPath)
    if (!safePath.safe) {
      continue
    }
    const target = resolve(worktreePath, safePath.rel)
    try {
      const s = await lstat(target)
      if (s.isSymbolicLink()) {
        const linkText = await readlink(target)
        const toDirectory = await stat(target).then(
          (source) => source.isDirectory(),
          () => false
        )
        await unlink(target)
        removed.push({ path: target, linkText, toDirectory })
      }
    } catch (error) {
      if (!isNonNullObject(error) || error.code !== 'ENOENT') {
        console.error(`[worktree-symlinks] Failed to remove "${safePath.rel}" (${target}):`, error)
      }
    }
  }
  return removed
}

export async function restoreWorktreeLinkedPaths(
  removed: readonly RemovedWorktreeLink[]
): Promise<void> {
  for (const { path, linkText, toDirectory } of removed.toReversed()) {
    try {
      await symlinkWorktreePath(linkText, path, toDirectory, process.platform)
    } catch (error) {
      if (!isNonNullObject(error) || error.code !== 'EEXIST') {
        console.error(`[worktree-symlinks] Failed to restore "${path}":`, error)
      }
    }
  }
}
