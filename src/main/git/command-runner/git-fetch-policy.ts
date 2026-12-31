import type { GitAdmissionTier } from '../../../shared/rpc-contract/source-control/git-admission-tier-params'
import { findGitSubcommandIndex } from '../../../shared/git/commands/git-command-classification'
import type { GitExecOptions } from './git-exec-options'

export const GIT_INTERACTIVE_FETCH_DEFAULT_TIMEOUT_MS = 60_000
export const GIT_STATUS_FETCH_TIMEOUT_MS = 30_000
export const GIT_BACKGROUND_FETCH_TIMEOUT_MS = 20_000

export function isGitFetchArgs(args: readonly string[]): boolean {
  const index = findGitSubcommandIndex(args)
  return index !== -1 && args[index] === 'fetch'
}

/** Automated fetches get a tighter wall-clock budget than a user-triggered fetch. */
export function resolveGitFetchTimeoutMs(
  options: Pick<GitExecOptions, 'timeout' | 'timeoutMsForTest'>,
  tier: GitAdmissionTier
): number {
  const requested = options.timeout ?? options.timeoutMsForTest
  if (tier === 'interactive') {
    return requested ?? GIT_INTERACTIVE_FETCH_DEFAULT_TIMEOUT_MS
  }
  const cap = tier === 'background' ? GIT_BACKGROUND_FETCH_TIMEOUT_MS : GIT_STATUS_FETCH_TIMEOUT_MS
  return requested !== undefined && requested > 0 ? Math.min(requested, cap) : cap
}
