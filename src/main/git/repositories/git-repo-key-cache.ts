import { setBoundedMapEntry } from '../../../shared/collections/bounded-collection'

const CACHE_MAX = 512

export type CachedGitRepoKey = { key: string; commonDir?: string }

const cache = new Map<string, CachedGitRepoKey>()

export function gitRepoKeyCacheKey(repoPath: string, wslDistro?: string): string {
  const runtimeKey = wslDistro ? `wsl:${wslDistro}` : 'local'
  return `${runtimeKey}::${repoPath}`
}

export function readCachedGitRepoKey(cacheKey: string): CachedGitRepoKey | undefined {
  return cache.get(cacheKey)
}

export function rememberCachedGitRepoKey(cacheKey: string, value: CachedGitRepoKey): string {
  setBoundedMapEntry(cache, cacheKey, value, CACHE_MAX)
  return value.key
}

/** A missing answer or caller-path fallback is not a verified shared repository identity. */
export function peekGitCommonDir(
  repoPath: string,
  options: { wslDistro?: string } = {}
): string | undefined {
  return cache.get(gitRepoKeyCacheKey(repoPath, options.wslDistro))?.commonDir
}

/** Verified `${runtimeKey}::${commonDir}` identity when canonicalization has already succeeded. */
export function peekGitRepoIdentity(
  repoPath: string,
  options: { wslDistro?: string } = {}
): string | undefined {
  const cacheKey = gitRepoKeyCacheKey(repoPath, options.wslDistro)
  const cached = cache.get(cacheKey)
  return cached !== undefined && cached.key !== cacheKey ? cached.key : undefined
}
