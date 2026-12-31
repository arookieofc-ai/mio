import { setBoundedMapEntry } from '../../../shared/collections/bounded-collection'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import { findGitSubcommandIndex } from '../../../shared/git/commands/git-command-classification'
import { GitCommandTimeoutError } from '../../../shared/git/commands/git-command-timeout'
import { isExecKilledError } from '../../../shared/git/remotes/git-remote-error'
import type { GitAdmissionTier } from '../../../shared/rpc-contract/source-control/git-admission-tier-params'
import { peekGitRepoIdentity } from '../repositories/git-repo-key-cache'

export const GIT_FETCH_BACKOFF_BASE_MS = 30_000
export const GIT_FETCH_BACKOFF_MAX_MS = 5 * 60_000
const MAX_TRACKED_FETCH_TARGETS = 256

const TRANSIENT_FETCH_ERROR_PATTERNS = [
  'timed out',
  'timeout',
  'network error',
  'network is unreachable',
  'could not resolve host',
  'temporary failure in name resolution',
  'connection refused',
  'connection reset',
  'connection closed',
  'early eof',
  'remote end hung up',
  'the requested url returned error: 5',
  'failed to connect',
  'connection timed out',
  'operation too slow',
  'low speed limit',
  'rpc failed',
  'recv failure',
  'send failure',
  'proxy connect aborted',
  'ssl connect error'
]

type FetchBackoffState = { failures: number; retryAt: number }
const backoffByTarget = new Map<string, FetchBackoffState>()

const FETCH_OPTIONS_WITH_VALUE = new Set([
  '--depth',
  '--deepen',
  '--shallow-since',
  '--shallow-exclude',
  '--negotiation-tip',
  '--upload-pack',
  '--jobs',
  '-j',
  '--refmap',
  '--server-option',
  '-o',
  '--filter',
  '--max-pack-size'
])

function fetchRemoteFromArgs(args: readonly string[]): string | null {
  const subcommandIndex = findGitSubcommandIndex(args)
  if (subcommandIndex === -1 || args[subcommandIndex] !== 'fetch') {
    return null
  }
  for (let index = subcommandIndex + 1; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--') {
      return args[index + 1] ?? '*'
    }
    if (arg.startsWith('-')) {
      if (FETCH_OPTIONS_WITH_VALUE.has(arg)) {
        index += 1
      }
      continue
    }
    return arg
  }
  return '*'
}

export function gitFetchBackoffKey(
  args: readonly string[],
  options: { cwd: string; wslDistro?: string }
): string | null {
  const remote = fetchRemoteFromArgs(args)
  if (remote === null) {
    return null
  }
  const runtimeKey = options.wslDistro ? `wsl:${options.wslDistro}` : 'local'
  const repoKey =
    peekGitRepoIdentity(options.cwd, options.wslDistro ? { wslDistro: options.wslDistro } : {}) ??
    `${runtimeKey}::${normalizeRuntimePathForComparison(options.cwd)}`
  return `${repoKey}::${remote}`
}

export function gitFetchBackoffError(key: string, now = Date.now()): Error | null {
  const state = backoffByTarget.get(key)
  if (!state) {
    return null
  }
  if (now >= state.retryAt) {
    return null
  }
  const seconds = Math.max(1, Math.ceil((state.retryAt - now) / 1000))
  const error = new Error(
    `git fetch is backing off after a recent network timeout; retry in ${seconds}s.`
  )
  error.name = 'GitFetchBackoffError'
  return error
}

export function recordGitFetchSuccess(key: string): void {
  backoffByTarget.delete(key)
}

export function assertGitFetchNotBackedOff(key: string | null, tier: GitAdmissionTier): void {
  if (!key || tier === 'interactive') {
    return
  }
  const error = gitFetchBackoffError(key)
  if (error) {
    throw error
  }
}

export function observeGitFetchBackoff<T>(
  key: string | null,
  signal: AbortSignal | undefined,
  run: () => Promise<T>
): Promise<T> {
  if (!key) {
    return run()
  }
  return run().then(
    (value) => {
      recordGitFetchSuccess(key)
      return value
    },
    (error) => {
      recordGitFetchFailure(key, error, signal)
      throw error
    }
  )
}

export function recordGitFetchFailure(
  key: string,
  error: unknown,
  signal: AbortSignal | undefined,
  now = Date.now()
): void {
  if (signal?.aborted || !isBackoffWorthyFetchFailure(error)) {
    return
  }
  const previous = backoffByTarget.get(key)
  const failures =
    (previous !== undefined && now - previous.retryAt <= GIT_FETCH_BACKOFF_MAX_MS
      ? previous.failures
      : 0) + 1
  const delayMs = Math.min(
    GIT_FETCH_BACKOFF_BASE_MS * 2 ** (failures - 1),
    GIT_FETCH_BACKOFF_MAX_MS
  )
  setBoundedMapEntry(
    backoffByTarget,
    key,
    { failures, retryAt: now + delayMs },
    MAX_TRACKED_FETCH_TARGETS
  )
}

export function resetGitFetchBackoffForTests(): void {
  backoffByTarget.clear()
}

function isBackoffWorthyFetchFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? error.name : undefined
  if (name === 'GitFetchBackoffError' || name === 'AbortError') {
    return false
  }
  const code = 'code' in error ? error.code : undefined
  if (
    error instanceof GitCommandTimeoutError ||
    isExecKilledError(error) ||
    name === 'GitCommandTimeoutError' ||
    name === 'TimeoutError' ||
    code === 'ETIMEDOUT'
  ) {
    return true
  }
  const message = error instanceof Error ? error.message : String(error)
  const normalized = message.toLowerCase()
  return TRANSIENT_FETCH_ERROR_PATTERNS.some((pattern) => normalized.includes(pattern))
}
