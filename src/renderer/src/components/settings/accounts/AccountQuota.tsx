import { useTranslate } from '@/i18n/use-translate'
import {
  getAccountReading,
  type ObservedAccountPlans
} from '@/lib/provider-accounts/observed-account-plans'
import { useAppStore } from '@/store'
import { getBlockedUsageWindows } from '../../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { AccountQuotaMeter } from '../../status-bar/usage/AccountQuotaMeter'
import { formatBlockedUsageReason } from '../../status-bar/usage/usage-blocked-reason'
import { primarySections } from '../../status-bar/usage/usage-headline-sections'
import { useResetCountdownClock } from '../../status-bar/usage/useResetCountdownClock'

export function AccountQuota({
  plans,
  id,
  slot
}: {
  plans: ObservedAccountPlans
  id: string
  slot: { runtime: 'host' | 'wsl'; wslDistro: string | null }
}): React.JSX.Element | null {
  const reading = getAccountReading(plans, id, slot)
  const t = useTranslate()
  const display = normalizeUsagePercentageDisplay(useAppStore((s) => s.usagePercentageDisplay))
  const limits = reading?.limits
  const windows = limits ? primarySections(limits, t) : []
  const now = useResetCountdownClock(windows.map(({ window }) => window.resetsAt))
  if (!limits || windows.length === 0) {
    return null
  }
  if (limits.status === 'error' || limits.status === 'unavailable') {
    return (
      <span className="text-xs text-muted-foreground">
        {t('auto.components.status.bar.tooltip.e740f92596', 'Refresh failed')}
      </span>
    )
  }
  const blocked = getBlockedUsageWindows(limits)
  return (
    <div className="flex flex-wrap gap-3">
      {windows.map(({ label, window }) => (
        <AccountQuotaMeter
          key={label}
          label={label}
          window={window}
          display={display}
          now={now}
          blockedReason={formatBlockedUsageReason(limits, blocked.get(window), now, t)}
          compact
        />
      ))}
    </div>
  )
}
