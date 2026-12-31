import { AsyncLocalStorage } from 'node:async_hooks'
import type { GitAdmissionTier } from '../../../../shared/rpc-contract/source-control/git-admission-tier-params'
import { isGitFetchArgs } from '../git-fetch-policy'

const operations = new AsyncLocalStorage<{ tier: GitAdmissionTier; active: boolean }>()

/** Async context keeps concurrent operations isolated without forwarding a tier through routing options. */
export function createGitOperationExecutor(tier: GitAdmissionTier) {
  return {
    async run<T>(operation: () => Promise<T>): Promise<T> {
      const scope = { tier, active: true }
      return operations.run(scope, async () => {
        try {
          return await operation()
        } finally {
          // Timers and detached work must not retain a completed create's priority.
          scope.active = false
        }
      })
    }
  }
}

export function resolveGitAdmissionTier(tier?: GitAdmissionTier): GitAdmissionTier {
  const scope = operations.getStore()
  return tier ?? (scope?.active ? scope.tier : undefined) ?? 'status'
}

/** An unscoped fetch is automated network work, not a status read. */
export function resolveGitCommandAdmissionTier(
  args: readonly string[],
  tier?: GitAdmissionTier
): GitAdmissionTier {
  if (tier) {
    return tier
  }
  const scope = operations.getStore()
  if (scope?.active) {
    return scope.tier
  }
  return isGitFetchArgs(args) ? 'background' : 'status'
}
