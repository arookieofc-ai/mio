import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState,
  CodexSystemDefaultIdentity
} from '../../../../../../shared/agent-accounts/managed-account-types'
import { resolveLocalAccountRuntimeTarget } from '../../../../../../shared/agent-accounts/local-account-runtime'
import { accountDistroKey } from '../../../../../../shared/agent-accounts/runtime-selection'
import { hostAccountSignInRunsOn } from '../../../../../../shared/agent-accounts/host-account-sign-in-types'
import type { ProviderAccountVisibilityOptions } from '../accounts-pane-types'
import { getRendererAppPlatform } from '../../../../app-shell/platform/renderer-app-platform'
import { getIntlLocale, translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  type LocalAccountRuntime,
  getHostRuntimeLabel
} from '../../../../lib/provider-accounts/account-runtime-label'

export const EMPTY_WSL_DISTROS: string[] = []

export function canSignInFromPane(options: ProviderAccountVisibilityOptions): boolean {
  return !options.remoteOwner || hostAccountSignInRunsOn(options.ownerPlatform)
}

export function accountLocationDescription(
  options: ProviderAccountVisibilityOptions,
  label: string,
  t: Translate
): string {
  if (!canSignInFromPane(options)) {
    return t('bots.host.signIn.start', 'Sign in on {{host}}', { host: label })
  }
  return options.remoteOwner
    ? t(
        'accounts.remoteScopeAccountsAddHere',
        'Showing accounts managed by {{value0}}. New accounts sign in there; you finish in this device’s browser.',
        { value0: label }
      )
    : t(
        'auto.components.settings.AccountsPane.c0a52abfc5',
        'Showing accounts for {{value0}}. New accounts are added there.',
        { value0: label }
      )
}

// System default has no saved identity; show live host login or custom-provider detail, falling back when signed out.
export function getCodexSystemDefaultSubtitle(
  identity: CodexSystemDefaultIdentity | undefined,
  runtimeSentenceLabel: string,
  t: Translate = translate,
  includesWsl = false
): string {
  // Keep the identity and note that the click also resets the remote WSL lanes it clears.
  const withWsl = (subtitle: string): string =>
    includesWsl
      ? t('accounts.selection.systemDefaultIncludingWsl', '{{value0}} · including WSL', {
          value0: subtitle
        })
      : subtitle
  if (identity?.authKind === 'oauth' && identity.email) {
    return withWsl(identity.email)
  }
  if (identity?.authKind === 'api-key') {
    return withWsl(
      t(
        'auto.components.settings.AccountsPane.codexSystemDefaultCustomProvider',
        'Custom provider — no usage tracked.'
      )
    )
  }
  if (includesWsl) {
    return t(
      'accounts.selection.codexSystemDefaultIncludingWsl',
      'Use your current {{value0}} Codex login, including WSL.',
      { value0: runtimeSentenceLabel }
    )
  }
  return t(
    'auto.components.settings.AccountsPane.fcc4093fc1',
    'Use your current {{value0}} Codex login.',
    { value0: runtimeSentenceLabel }
  )
}

export function getCodexAccountRuntimeLabel(
  account: CodexRateLimitAccountsState['accounts'][number],
  hostLabel = getHostRuntimeLabel()
): string {
  if (account.managedHomeRuntime === 'wsl') {
    return account.wslDistro ? `WSL ${account.wslDistro}` : 'WSL'
  }
  return hostLabel
}

export function getClaudeAccountRuntimeLabel(
  account: ClaudeRateLimitAccountsState['accounts'][number],
  hostLabel = getHostRuntimeLabel()
): string {
  if (account.managedAuthRuntime === 'wsl') {
    return account.wslDistro ? `WSL ${account.wslDistro}` : 'WSL'
  }
  return hostLabel
}

export function getSelectedAccountRuntime(
  settings: GlobalSettings,
  wslSupportedPlatform: boolean,
  wslAvailable: boolean,
  wslDistros: string[],
  wslCapabilitiesLoading: boolean,
  /** A WSL host's distro: its accounts are this desktop's for that distro, with no location to pick. */
  wslHostDistro: string | null = null,
  t: Translate = translate
): LocalAccountRuntime & { unavailable?: boolean } {
  // Display the concrete target behind persisted auto policy.
  const resolvedRuntime = wslHostDistro
    ? { runtime: 'wsl' as const, wslDistro: wslHostDistro }
    : resolveLocalAccountRuntimeTarget(settings, getRendererAppPlatform())
  if ((wslSupportedPlatform || wslHostDistro) && resolvedRuntime.runtime === 'wsl') {
    const configuredDistro = resolvedRuntime.wslDistro?.trim() || null
    const matchingDistro = configuredDistro
      ? wslDistros.find((distro) => accountDistroKey(distro) === accountDistroKey(configuredDistro))
      : undefined
    // Keep a pinned distro concrete even when WSL no longer lists it.
    const selectedDistro = configuredDistro
      ? matchingDistro?.trim() || configuredDistro
      : wslAvailable && !wslCapabilitiesLoading
        ? (wslDistros.find((distro) => distro.trim().length > 0)?.trim() ?? null)
        : null
    return {
      runtime: 'wsl',
      wslDistro: selectedDistro,
      wslDefault: !configuredDistro,
      unavailable:
        wslCapabilitiesLoading ||
        !wslAvailable ||
        !selectedDistro ||
        Boolean(configuredDistro && !matchingDistro),
      label: selectedDistro
        ? `WSL ${selectedDistro}`
        : t('auto.components.settings.AccountsPane.2358ac71d2', 'WSL default')
    }
  }
  return { runtime: 'host', label: getHostRuntimeLabel(t) }
}

export function formatAccountTimestamp(
  timestamp: number,
  intlLocale: string = getIntlLocale()
): string {
  return new Date(timestamp).toLocaleString(intlLocale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

/** One secondary line from whichever account details are known. */
export function joinAccountDetails(parts: readonly (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(' · ')
}
