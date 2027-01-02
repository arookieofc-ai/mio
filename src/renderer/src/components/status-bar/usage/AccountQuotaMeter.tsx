import { LockKeyhole } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { quotaExpired } from '@/lib/provider-accounts/account-quota-windows'
import { cn } from '@/lib/class-names'
import type { RateLimitWindow } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { UsageBar } from './usage-meter'
import { formatBareUsagePercentage, formatUsagePercentageLabel } from './usage-percentage-label'
import { formatResetsInCaption, validResetAt } from './usage-reset-caption'

export function AccountQuotaMeter({
  label,
  window,
  now,
  display,
  blockedReason,
  compact = false,
  stale = false
}: {
  label: string
  window: RateLimitWindow
  now: number
  display: UsagePercentageDisplay
  blockedReason: string | null
  compact?: boolean
  stale?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const expired = quotaExpired(window, now)
  const usable = !expired && !blockedReason && Number.isFinite(window.usedPercent)
  const reset = validResetAt(window.resetsAt)
  const shortLabel =
    compact && display === 'remaining'
      ? window.windowMinutes === 300
        ? t('accounts.directory.session', '5h left')
        : window.windowMinutes === 10080
          ? t('accounts.directory.weekly', 'Week left')
          : null
      : null
  const caption = expired
    ? t('stats.quota.expired', 'Reset passed · refresh')
    : (blockedReason ?? formatResetsInCaption(reset, now, locale, t) ?? window.resetDescription)
  const resetTime = reset === null ? null : new Date(reset).toLocaleString(locale)
  const title =
    blockedReason && !expired
      ? [blockedReason, formatUsagePercentageLabel(window.usedPercent, display, t)].join(' · ')
      : [compact ? caption : null, resetTime].filter(Boolean).join(' · ')
  return (
    <div className="min-w-0 space-y-1 text-xs tabular-nums" title={title || undefined}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="min-w-0 break-words text-muted-foreground">{shortLabel ?? label}</span>
        <span
          className={cn(
            'flex shrink-0 items-center gap-1 font-medium',
            (blockedReason || stale) && 'text-muted-foreground'
          )}
        >
          {blockedReason && !expired ? (
            <LockKeyhole className="size-3" aria-label={blockedReason} />
          ) : null}
          {usable
            ? shortLabel
              ? formatBareUsagePercentage(window.usedPercent, display, t)
              : formatUsagePercentageLabel(window.usedPercent, display, t)
            : blockedReason && !expired
              ? t('stats.quota.blocked', 'Blocked')
              : '—'}
        </span>
      </div>
      {usable ? (
        <UsageBar
          usedPercent={window.usedPercent}
          display={display}
          tone={stale ? 'plain' : 'health'}
          className={compact ? 'h-1' : 'h-1.5'}
          trackClassName="bg-foreground/10"
        />
      ) : (
        <div className={cn('rounded-full bg-foreground/10', compact ? 'h-1' : 'h-1.5')} />
      )}
      {caption ? (
        <p
          className={cn(
            'whitespace-nowrap',
            compact
              ? 'sr-only'
              : expired || blockedReason
                ? 'text-status-warning-text'
                : 'text-muted-foreground'
          )}
        >
          {caption}
        </p>
      ) : null}
    </div>
  )
}
