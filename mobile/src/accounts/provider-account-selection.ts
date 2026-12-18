import type { Translate } from '../i18n/mobile-i18n'
import type { AccountsSnapshot, RateLimitRuntimeTarget } from './accounts-snapshot'
import { resolveUsageAccountSelection, type ProviderKey } from './usage/usage-selectors'

export type ProviderRuntime = 'host' | 'wsl'

export type ManagedAccountRuntimeFields = {
  managedAuthRuntime?: ProviderRuntime
  managedHomeRuntime?: ProviderRuntime
  wslDistro?: string | null
}

export function managedAccountRuntime(
  provider: ProviderKey,
  account: ManagedAccountRuntimeFields
): { runtime: ProviderRuntime; wslDistro: string | null | undefined } {
  const runtime = provider === 'claude' ? account.managedAuthRuntime : account.managedHomeRuntime
  return {
    runtime: runtime ?? 'host',
    wslDistro: runtime === 'wsl' ? account.wslDistro : null
  }
}

export function wslRuntimeLabel(t: Translate, wslDistro: string | null | undefined): string {
  return wslDistro
    ? t('worktree.desktopWslHostNotice.distroHost', 'WSL distro {{distro}}', { distro: wslDistro })
    : t('session.sheets.shellWsl', 'WSL')
}

export type ProviderAccountSwitchRequest =
  | {
      method: 'accounts.selectClaude' | 'accounts.selectCodex'
      params: { accountId: string | null }
    }
  | {
      method: 'accounts.selectClaudeForTarget' | 'accounts.selectCodexForTarget'
      params: { accountId: null; target: RateLimitRuntimeTarget }
    }

/**
 * Concrete IDs carry their own lane on the host, so only a WSL System default needs the targeted RPC.
 * An unresolved lane or cached offline snapshot stays read-only.
 */
export function resolveProviderAccountSwitchRequest(input: {
  snapshot: AccountsSnapshot
  provider: ProviderKey
  accountId: string | null
  live: boolean
}): ProviderAccountSwitchRequest | null {
  if (!input.live) {
    return null
  }
  if (resolveUsageAccountSelection(input.snapshot, input.provider).kind !== 'selected') {
    return null
  }
  const target = input.snapshot.rateLimits[`${input.provider}Target`]
  if (input.accountId === null && target.runtime === 'wsl') {
    return {
      method:
        input.provider === 'claude'
          ? 'accounts.selectClaudeForTarget'
          : 'accounts.selectCodexForTarget',
      params: { accountId: null, target }
    }
  }
  return {
    method: input.provider === 'claude' ? 'accounts.selectClaude' : 'accounts.selectCodex',
    params: { accountId: input.accountId }
  }
}
