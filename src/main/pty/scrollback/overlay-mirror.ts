// Pi/OpenCode overlays link into user-owned state; teardown must never follow symlinks/junctions or leave the owned root (#1083).

import { link, lstat, readdir, rmdir, symlink, unlink } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { copyPath } from '../../../shared/copy-path'

export async function mirrorEntry(sourcePath: string, targetPath: string): Promise<void> {
  // Mirror user symlinks themselves; Windows junctions can also report isDirectory(), so test isSymbolicLink() first.
  const sourceStats = await lstat(sourcePath)
  const isSymlink = sourceStats.isSymbolicLink()
  const isDirectoryLike = !isSymlink && sourceStats.isDirectory()

  if (process.platform === 'win32') {
    if (isDirectoryLike) {
      await symlink(sourcePath, targetPath, 'junction')
      return
    }

    try {
      await link(sourcePath, targetPath)
      return
    } catch {
      await copyPath(sourcePath, targetPath)
      return
    }
  }

  await symlink(sourcePath, targetPath, isDirectoryLike ? 'dir' : 'file')
}

// A junction may report both flags; descending into it would delete the linked user directory (#1083).
export function isSafeDescendCandidate(stats: {
  isSymbolicLink(): boolean
  isDirectory(): boolean
}): boolean {
  if (stats.isSymbolicLink()) {
    return false
  }
  return stats.isDirectory()
}

// fs.rm recursion has followed Windows junctions into user state; unlink links and recurse only into real directories.
export async function safeRemoveTree(path: string): Promise<void> {
  let stat
  try {
    stat = await lstat(path)
  } catch {
    return
  }

  if (!isSafeDescendCandidate(stat)) {
    try {
      await unlink(path)
    } catch {
      // Windows indexers/antivirus may hold links; leftovers are safe and rebuilt on next spawn.
    }
    return
  }

  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return
  }

  for (const entry of entries) {
    const child = join(path, entry.name)
    if (isSafeDescendCandidate(entry)) {
      await safeRemoveTree(child)
      continue
    }
    try {
      await unlink(child)
    } catch {}
  }

  try {
    await rmdir(path)
  } catch {
    // Failed child unlinks may leave a harmless nonempty directory.
  }
}

// Reject symlink parents inside the owned overlay.
async function hasSafeOverlayAncestors(root: string, relativeTarget: string): Promise<boolean> {
  let current = root
  try {
    if ((await lstat(current)).isSymbolicLink()) {
      return false
    }
  } catch (error) {
    return !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'
  }
  const segments = relativeTarget.split(sep).filter(Boolean)
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment)
    if (index === segments.length - 1) {
      break
    }
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        return false
      }
    } catch (error) {
      return !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'
    }
  }
  return true
}

// Refuse paths outside the owned root; log misconfiguration without crashing PTY spawn.
export async function safeRemoveOverlay(overlayDir: string, overlayRoot: string): Promise<void> {
  const resolvedRoot = resolve(overlayRoot)
  const resolvedTarget = resolve(overlayDir)
  const rel = relative(resolvedRoot, resolvedTarget)
  if (
    rel === '' ||
    rel === '..' ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel) ||
    !(await hasSafeOverlayAncestors(resolvedRoot, rel))
  ) {
    console.warn(
      `[overlay-mirror] refusing to remove overlay outside root: target=${resolvedTarget} root=${resolvedRoot}`
    )
    return
  }
  await safeRemoveTree(resolvedTarget)
}
