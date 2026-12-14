import type { Translate } from '@/i18n/use-translate'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  MagpieAccountQuotaWindow,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import { formatLocalizedResetDuration, formatResetsInCaption } from '../usage/usage-reset-caption'
import { getMagpieWindowUsedPercent, parseMagpieAccountDisplay } from './magpie-account-menu-format'
import { magpieWindowCategoryKey, parseMagpieResetAtMs } from './magpie-account-usage-sync'

export type MagpieFormattedWindowLine = {
  key: string
  label: string
  percentText: string
  resetText: string | null
  exhausted: boolean
}

export function formatMagpieWindowShortName(name: string, t?: Translate): string {
  const trimmed = name.trim()
  const weeklyLabel = t ? t('auto.components.status.bar.tooltip.252c096536', 'Weekly') : '7d'
  const parts = trimmed.split('·').map((part) => part.trim())
  const formatSegment = (segment: string, compact: boolean): string => {
    const lower = segment.toLowerCase()
    if (/^5\s*hours?$/.test(lower) || lower === '5h') {
      return '5h'
    }
    if (/^7\s*days?$/.test(lower) || lower === '7d' || lower === 'weekly') {
      return compact ? '7d' : weeklyLabel
    }
    if (/^1\s*day$/.test(lower)) {
      return '1d'
    }
    if (/^30\s*days?$/.test(lower)) {
      return '30d'
    }
    if (lower === 'claude & gpt') {
      return 'Claude/GPT'
    }
    return segment
  }
  if (parts.length > 1) {
    const group = formatSegment(parts[0]!, true)
    const rest = parts.slice(1).map((segment) => formatSegment(segment, true))
    return `${group} ${rest.join(' ')}`
  }
  return formatSegment(trimmed, false)
}

function displayPercentForWindow(
  window: MagpieAccountQuotaWindow,
  display: UsagePercentageDisplay
): { shownPercent: number; usedPercent: number } | null {
  const usedPercent = getMagpieWindowUsedPercent(window)
  if (usedPercent === null) {
    return null
  }
  const raw = display === 'used' ? usedPercent : 100 - usedPercent
  return {
    shownPercent: Math.max(0, Math.min(100, Math.round(raw))),
    usedPercent
  }
}

function windowPriorityScore(window: MagpieAccountQuotaWindow): number {
  const key = magpieWindowCategoryKey(window.name)
  if (key === '5h' || key.endsWith('::5h')) {
    return 0
  }
  if (key === '7d' || key.endsWith('::7d')) {
    return 1
  }
  return 2
}

/**
 * Formats up to `maxLines` concise window entries (label, percentage, and compact reset countdown)
 * for inline display inside account switcher rows.
 */
export function formatMagpieAccountWindowLines(
  windows: readonly MagpieAccountQuotaWindow[],
  display: UsagePercentageDisplay,
  now: number,
  intlLocale: string,
  t: Translate,
  maxLines = 2
): MagpieFormattedWindowLine[] {
  const measured = windows
    .map((window, index) => {
      const pct = displayPercentForWindow(window, display)
      if (!pct) {
        return null
      }
      return { window, index, ...pct }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)

  if (measured.length === 0) {
    return []
  }

  // When more than `maxLines` windows exist (e.g. Antigravity 4 pools), surface tightest first.
  const selected =
    measured.length <= maxLines
      ? measured
      : [...measured]
          .sort(
            (a, b) =>
              b.usedPercent - a.usedPercent ||
              windowPriorityScore(a.window) - windowPriorityScore(b.window) ||
              a.index - b.index
          )
          .slice(0, maxLines)

  return selected.map(({ window, shownPercent, usedPercent }) => {
    const resetMs = parseMagpieResetAtMs(window.resetsAt)
    const duration =
      resetMs !== null ? formatLocalizedResetDuration(resetMs, now, intlLocale) : null
    const resetText =
      resetMs === null
        ? null
        : duration !== null
          ? duration
          : t('auto.components.status.bar.InlineUsageBars.resetsNow', 'resets now')
    const exhausted = usedPercent >= 100 && (resetMs === null || resetMs > now)
    return {
      key: window.name,
      label: formatMagpieWindowShortName(window.name, t),
      percentText: `${shownPercent}%`,
      resetText,
      exhausted
    }
  })
}

/** Builds a multi-line tooltip with account identity and every quota window + reset countdown. */
export function formatMagpieAccountTooltip(
  account: MagpieSubscriptionAccount,
  display: UsagePercentageDisplay,
  now: number,
  intlLocale: string,
  t: Translate
): string {
  const info = parseMagpieAccountDisplay(account)
  const detailParts: string[] = []
  if (info.detail) {
    detailParts.push(info.detail)
  }
  if (!account.on) {
    detailParts.push(t('settings.magpie.accounts.off', 'off'))
  }
  const header = detailParts.length > 0 ? `${info.label} (${detailParts.join(' · ')})` : info.label
  const lines: string[] = [header]
  const unitWord =
    display === 'used'
      ? t('auto.components.status.bar.AccountSwitchList.used', 'Used')
      : t('auto.components.status.bar.AccountSwitchList.left', 'Left')

  for (const window of account.windows) {
    const pct = displayPercentForWindow(window, display)
    const resetMs = parseMagpieResetAtMs(window.resetsAt)
    const resetCaption = formatResetsInCaption(resetMs, now, intlLocale, t)
    const label = formatMagpieWindowShortName(window.name, t)
    const valuePart = pct
      ? window.display
        ? `${pct.shownPercent}% ${unitWord} (${window.display})`
        : `${pct.shownPercent}% ${unitWord}`
      : (window.display ?? '')
    if (!valuePart && !resetCaption) {
      continue
    }
    const parts = [valuePart, resetCaption].filter(Boolean)
    lines.push(`${label}: ${parts.join(' · ')}`)
  }
  return lines.join('\n')
}

/** Returns the soonest reset label across an account's windows for Magpie roster rows. */
export function formatMagpieSoonestReset(
  windows: readonly MagpieAccountQuotaWindow[],
  now: number,
  intlLocale: string,
  t: Translate
): string | null {
  const resets = windows
    .map((window) => parseMagpieResetAtMs(window.resetsAt))
    .filter((ms): ms is number => ms !== null)
  if (resets.length === 0) {
    return null
  }
  const pending = resets.filter((ms) => ms > now)
  const nextReset = Math.min(...(pending.length > 0 ? pending : resets))
  const duration = formatLocalizedResetDuration(nextReset, now, intlLocale)
  return duration === null
    ? t('auto.components.status.bar.UsageRosterPanel.resetsNow', 'Resets now')
    : t('auto.components.status.bar.UsageRosterPanel.resetsIn', 'Resets in {{duration}}', {
        duration
      })
}
