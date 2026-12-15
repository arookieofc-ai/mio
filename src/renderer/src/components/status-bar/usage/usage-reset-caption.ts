import type { Translate } from '@/i18n/use-translate'
import type { UsageSection } from './usage-headline-sections'
import type { RateLimitWindow } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { validResetAt } from '../../../../../shared/agent-usage/rate-limits/rate-limit-reset-format'
import { formatCompactResetDuration } from './rate-limit-window-localized-label'

export { validResetAt }

/** Locale-aware "3h 35m"; null when the reset is unknown or already passed. */
export function formatLocalizedResetDuration(
  resetsAt: number | null | undefined,
  now: number,
  intlLocale: string
): string | null {
  const at = validResetAt(resetsAt)
  if (at == null || at <= now) {
    return null
  }
  return formatCompactResetDuration(at - now, intlLocale)
}

/** "resets in 3h 35m" / "resets now"; null when the window reports no reset. */
export function formatResetsInCaption(
  resetsAt: number | null | undefined,
  now: number,
  intlLocale: string,
  t: Translate
): string | null {
  const at = validResetAt(resetsAt)
  if (at == null) {
    return null
  }
  const duration = formatLocalizedResetDuration(at, now, intlLocale)
  return duration === null
    ? t('auto.components.status.bar.InlineUsageBars.resetsNow', 'resets now')
    : t('auto.components.status.bar.InlineUsageBars.resetsIn', 'resets in {{duration}}', {
        duration
      })
}

/** "Resets in 3h 12m" for the provider's next reset; Detailed rows show it beside the name.
 *  A window blocked by a spent one frees nothing at its own reset, so it is skipped. */
export function soonestResetLabel(
  sections: UsageSection[],
  now: number,
  intlLocale: string,
  t: Translate,
  blocked?: ReadonlyMap<RateLimitWindow, RateLimitWindow> | null
): string | null {
  const resets = sections
    .filter((section) => !blocked?.has(section.window))
    .map((section) => validResetAt(section.window.resetsAt))
    .filter((resetAt): resetAt is number => resetAt !== null)
  if (resets.length === 0) {
    return null
  }
  // Why: a passed reset in a stale snapshot must not hide the next pending one.
  const pending = resets.filter((resetAt) => resetAt > now)
  const nextReset = Math.min(...(pending.length > 0 ? pending : resets))
  const duration = formatLocalizedResetDuration(nextReset, now, intlLocale)
  return duration === null
    ? t('auto.components.status.bar.UsageRosterPanel.resetsNow', 'Resets now')
    : t('auto.components.status.bar.UsageRosterPanel.resetsIn', 'Resets in {{duration}}', {
        duration
      })
}
