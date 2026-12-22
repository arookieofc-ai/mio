import { readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'
import {
  resolveGitMetadataPath,
  resolveWorktreeHostPath
} from '../../../shared/git/metadata/git-metadata-path'
import { parseGitdirMarkerPayload } from '../../../shared/git/metadata/gitdir-marker-payload'
import type { GitRuntimeOptions } from '../command-runner/git-runtime-options'

export async function resolveGitDir(
  worktreePath: string,
  options: Pick<GitRuntimeOptions, 'wslDistro'> = {}
): Promise<string> {
  // Translate guest paths before Node reads or resolves relative pointers in the Win32 namespace.
  const hostWorktreePath = resolveWorktreeHostPath(worktreePath, options) ?? worktreePath
  const dotGitPath = path.join(hostWorktreePath, '.git')

  try {
    const gitDir = parseGitdirMarkerPayload(await readFile(dotGitPath, 'utf-8'))
    if (gitDir) {
      return resolveGitMetadataPath(hostWorktreePath, gitDir, options) ?? dotGitPath
    }
  } catch {}

  return dotGitPath
}

/** Linked worktrees name their shared object store in `commondir`; a main gitdir is its own. */
export async function resolveGitCommonDir(gitDir: string): Promise<string> {
  try {
    const entry = (await readFile(path.join(gitDir, 'commondir'), 'utf-8')).trim()
    return entry ? path.resolve(gitDir, entry) : gitDir
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return gitDir
    }
    throw error
  }
}

export async function isValidGitDirectory(dirPath: string): Promise<boolean> {
  const headStat = await stat(path.join(dirPath, 'HEAD')).catch(() => null)
  if (!headStat?.isFile()) {
    return false
  }
  const [objectsStat, commonDirStat, refsStat, reftableStat] = await Promise.all([
    stat(path.join(dirPath, 'objects')).catch(() => null),
    stat(path.join(dirPath, 'commondir')).catch(() => null),
    stat(path.join(dirPath, 'refs')).catch(() => null),
    stat(path.join(dirPath, 'reftable')).catch(() => null)
  ])
  const hasObjects = Boolean(objectsStat?.isDirectory() || commonDirStat?.isFile())
  const hasRefs = Boolean(
    refsStat?.isDirectory() || reftableStat?.isDirectory() || commonDirStat?.isFile()
  )
  return hasObjects && hasRefs
}
