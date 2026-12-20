import type { RuntimeAccountServices } from './runtime-account-snapshots'

export async function refreshRuntimeAccountsForMobile(
  services: RuntimeAccountServices
): Promise<void> {
  const { rateLimits } = services
  await Promise.allSettled([
    rateLimits.refresh(),
    rateLimits.fetchInactiveClaudeAccountsOnOpen(),
    rateLimits.fetchInactiveCodexAccountsOnOpen()
  ])
}

export async function refreshRuntimeAccountsForMobileSubscriber(
  services: RuntimeAccountServices
): Promise<void> {
  const { rateLimits } = services
  await Promise.allSettled([
    rateLimits.refreshIfStale(),
    rateLimits.fetchInactiveClaudeAccountsOnOpen(),
    rateLimits.fetchInactiveCodexAccountsOnOpen()
  ])
}
