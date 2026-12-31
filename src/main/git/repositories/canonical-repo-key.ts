import type { LocalGitExecOptions } from '../refs/resolution/repo-default-base-ref'
import type { GitExecOptions } from '../command-runner/git-exec-options'
import { parseWslUncPath, toWslExecutionSpace } from '../../../shared/file-access/wsl-paths'
import { gitExecFileAsync } from '../command-runner/git-exec-file'
import { resolveRevParsePath } from '../worktrees/catalog/worktree-path-comparison'
import {
  gitRepoKeyCacheKey,
  readCachedGitRepoKey,
  rememberCachedGitRepoKey
} from './git-repo-key-cache'

export { peekGitCommonDir } from './git-repo-key-cache'

/** Fetch serialization and ref maintenance share a host-scoped Git common-dir identity across worktrees. */

export type CanonicalRepoKeyOptions = LocalGitExecOptions &
  Pick<GitExecOptions, 'signal' | 'canStart'>

/** Git < 2.31 echoes unsupported --path-format=absolute; resolve its relative answer to prevent key collisions. */
export function readGitCommonDir(stdout: string, repoPath: string): string | undefined {
  const commonDir = stdout
    .split('\n')
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))
    .findLast((line) => line.length > 0 && !line.startsWith('-'))
  return commonDir ? resolveRevParsePath(toWslExecutionSpace(repoPath), commonDir) : undefined
}

/** `${runtimeKey}::${gitCommonDir}`, falling back to the caller's path. */
export async function getCanonicalRepoKey(
  repoPath: string,
  options: CanonicalRepoKeyOptions = {}
): Promise<string> {
  const runtimeKey = options.wslDistro ? `wsl:${options.wslDistro}` : 'local'
  const cacheKey = gitRepoKeyCacheKey(repoPath, options.wslDistro)
  const cached = readCachedGitRepoKey(cacheKey)
  if (cached !== undefined) {
    return rememberCachedGitRepoKey(cacheKey, cached)
  }
  try {
    const { stdout } = await gitExecFileAsync(
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: repoPath, ...options }
    )
    const commonDir = readGitCommonDir(stdout, repoPath)
    if (commonDir) {
      return rememberCachedGitRepoKey(cacheKey, {
        key: `${runtimeKey}::${commonDir}`,
        // Drive-path routing may change Git hosts; only unambiguous namespaces prove provenance.
        ...(process.platform !== 'win32' || parseWslUncPath(repoPath) ? { commonDir } : {})
      })
    }
  } catch (error) {
    // Cancellation is unavailable identity, not a caller-path identity to cache.
    if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw error
    }
    // The caller path remains a safe serialization key when canonicalization fails.
  }
  return rememberCachedGitRepoKey(cacheKey, { key: cacheKey })
}
