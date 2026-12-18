import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { RateLimitRuntimeTarget } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { resolveLocalAccountRuntimeTarget } from '../../../../../shared/agent-accounts/local-account-runtime'
import {
  accountDistroKey,
  isConcreteAccountTarget
} from '../../../../../shared/agent-accounts/runtime-selection'
import { claudeInactiveUsageId } from '../../../../../shared/agent-accounts/claude/claude-system-default-usage'
import { getRendererAppPlatform } from '../../../app-shell/platform/renderer-app-platform'
import { translate } from '@/i18n/i18n'
import { getHostRuntimeLabel } from '../../../lib/provider-accounts/account-runtime-label'

export type CodexStatusRuntimeTarget = {
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

export type CodexStatusSwitchTarget = {
  id: string | null
  apiAccount?: true
  /** Full one-line label, e.g. for the details header. */
  label: string
  /** Row title and its secondary line; `detail` holds the workspace or disambiguating ID. */
  name: string
  detail: string | null
  active: boolean
  runtimeTarget: CodexStatusRuntimeTarget
  /** Shown for attribution/history, but cannot be selected while the lane is read-only. */
  disabled?: boolean
}

export type CodexStatusSwitchGroup = {
  key: string
  label: string
  runtimeTarget: CodexStatusRuntimeTarget
  readOnly: boolean
  targets: CodexStatusSwitchTarget[]
}

export type ClaudeStatusSwitchTarget = {
  apiAccount?: true
  usageAccountId?: string
  usableAccountId?: string | null
  detail?: string
  id: string | null
  label: string
  active: boolean
  runtimeTarget: CodexStatusRuntimeTarget
  /** Set for an account that must be signed in again (or fixed) before it can be selected. */
  disabled?: boolean
  /** Its folder holds no login yet; the switcher offers Sign in on it. */
  needsSignIn?: boolean
  hint?: string | null
}

/** Inactive-usage key: a saved row reads its usable duplicate; System default reads the host login. */
export function claudeRowUsageId(target: ClaudeStatusSwitchTarget): string | null {
  return target.id ? (target.usageAccountId ?? target.id) : claudeInactiveUsageId(target)
}

export type ClaudeStatusSwitchGroup = {
  key: string
  label: string
  runtimeTarget: CodexStatusRuntimeTarget
  readOnly: boolean
  targets: ClaudeStatusSwitchTarget[]
}

export type StatusSwitchWslCapabilities = {
  wslAvailable: boolean
  wslDistros: readonly string[]
  isLoading: boolean
}

export type StatusSwitchGroupOptions = {
  fallbackWslDistro?: string | null
  includeFallbackWsl?: boolean
  hostLabel?: string
  remoteUnreachable?: boolean
  wslCapabilities?: StatusSwitchWslCapabilities | null
}

export { accountDistroKey as getCodexStatusWslKey }

export function getSingleConcreteWslDistro(
  candidates: Iterable<string | null | undefined>
): string | null {
  const distros = new Map<string, string>()
  for (const candidate of candidates) {
    const distro = candidate?.trim()
    const key = accountDistroKey(distro)
    if (distro && key !== '__default__') {
      distros.set(key, distro)
    }
  }
  return distros.size === 1 ? (distros.values().next().value ?? null) : null
}

/** An unresolved default distro or an unavailable lane must never authorize a write. */
export function isStatusSwitchTargetWritable(
  target: CodexStatusRuntimeTarget,
  options: Pick<StatusSwitchGroupOptions, 'remoteUnreachable' | 'wslCapabilities'> = {}
): boolean {
  if (options.remoteUnreachable) {
    return false
  }
  if (target.runtime === 'host') {
    return true
  }
  if (!isConcreteAccountTarget(target)) {
    return false
  }
  const capabilities = options.wslCapabilities
  if (capabilities === undefined) {
    return true
  }
  if (capabilities === null || capabilities.isLoading || !capabilities.wslAvailable) {
    return false
  }
  const targetKey = accountDistroKey(target.wslDistro)
  return capabilities.wslDistros.some((distro) => accountDistroKey(distro) === targetKey)
}

export function resolveStatusWslDistroName(
  key: string,
  candidates: readonly (string | null | undefined)[]
): string | null {
  const normalizedKey = accountDistroKey(key)
  if (normalizedKey === '__default__') {
    return null
  }
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    if (trimmed && accountDistroKey(trimmed) === normalizedKey) {
      return trimmed
    }
  }
  return key
}

export function getCodexStatusRuntimeLabel(
  target: CodexStatusRuntimeTarget,
  hostLabel = getHostRuntimeLabel()
): string {
  if (target.runtime === 'host') {
    return hostLabel
  }
  return target.wslDistro
    ? `WSL ${target.wslDistro}`
    : translate('auto.components.status.bar.runtimeTargets.wslDefault', 'WSL default')
}

export function getCodexStatusRuntimeKey(target: CodexStatusRuntimeTarget): string {
  return target.runtime === 'host' ? 'host' : `wsl:${accountDistroKey(target.wslDistro)}`
}

export function toCodexStatusRuntimeTarget(
  target: RateLimitRuntimeTarget | undefined
): CodexStatusRuntimeTarget {
  if (target?.runtime === 'wsl') {
    return { runtime: 'wsl', wslDistro: target.wslDistro }
  }
  return { runtime: 'host', wslDistro: null }
}

export function getStatusBarPreferredWslDistro(
  settings: GlobalSettings | null | undefined,
  wslDistros: string[],
  platform: NodeJS.Platform = getRendererAppPlatform()
): string | null {
  if (settings) {
    const target = resolveLocalAccountRuntimeTarget(settings, platform)
    if (target.runtime === 'wsl' && target.wslDistro) {
      return target.wslDistro
    }
  }
  return wslDistros.length === 1 ? wslDistros[0] : null
}

export function shouldIncludeSettingsWslRuntime(
  settings: GlobalSettings | null | undefined
): boolean {
  if (!settings) {
    return false
  }
  // Why: the fallback group must match the concrete runtime used for account polling.
  return resolveLocalAccountRuntimeTarget(settings, getRendererAppPlatform()).runtime === 'wsl'
}
