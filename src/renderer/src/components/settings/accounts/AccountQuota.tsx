import { useTranslate } from '@/i18n/use-translate'
import {
  getAccountReading,
  type ObservedAccountPlans
} from '@/lib/provider-accounts/observed-account-plans'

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
  if (!reading || (reading.session === null && reading.weekly === null)) {
    return null
  }
  return (
    <div className="flex gap-3 text-xs tabular-nums text-muted-foreground">
      {(
        [
          ['session', t('accounts.directory.session', '5h left')],
          ['weekly', t('accounts.directory.weekly', 'Week left')]
        ] as const
      ).map(([key, label]) => {
        const used = reading[key]
        if (used === null || !Number.isFinite(used)) {
          return null
        }
        const remaining = Math.max(0, Math.min(100, Math.round(100 - used)))
        return (
          <div key={key} className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span>{label}</span>
              <span className="text-foreground">{remaining}%</span>
            </div>
            <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={
                  remaining <= 10 ? 'h-full bg-status-warning' : 'h-full bg-status-success'
                }
                style={{ width: `${remaining}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
