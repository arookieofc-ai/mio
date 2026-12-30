import { Activity } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Badge } from '../ui/badge'
import { ProviderUsageRow } from './usage-overview-sections'
import type { UsageOverviewModel, UsageProviderId } from './usage-overview-types'

/** Renders the provider breakdown cards and scan-range caveats beneath the overview charts. */
export function UsageOverviewProvidersSection({
  overview,
  allProvidersKnown,
  fullScanProviderDetails,
  fullScanCost,
  knownProviders,
  onEnableProvider
}: {
  overview: UsageOverviewModel
  allProvidersKnown: boolean
  fullScanProviderDetails: boolean
  fullScanCost: boolean
  knownProviders: Record<UsageProviderId, unknown>
  onEnableProvider: (providerId: UsageProviderId) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.UsageOverviewPane.33f7b043d2', 'Providers')}
          </h4>
          <p className="text-xs tabular-nums text-muted-foreground">
            {allProvidersKnown
              ? t(
                  'auto.components.stats.UsageOverviewPane.providersEnabledWithData',
                  '{{enabled}} enabled - {{withData}} with data',
                  { enabled: overview.enabledProviderCount, withData: overview.dataProviderCount }
                )
              : '—'}
          </p>
        </div>
        <Badge
          variant="outline"
          title={t('components.stats.usageMultiMetric.sessions', 'Active sessions')}
        >
          <Activity className="size-3" />
          <span className="tabular-nums">
            {t('auto.components.stats.UsageOverviewPane.sessionCount', '{{formatted}} sessions', {
              count: overview.sessions,
              formatted: overview.sessions.toLocaleString(intlLocale),
              defaultValue_one: '{{formatted}} session'
            })}
          </span>
        </Badge>
      </div>
      {fullScanProviderDetails ? (
        <p className="text-xs text-muted-foreground">
          {fullScanCost
            ? t(
                'stats.usageDates.fullScanProviderDetails',
                'Session and activity counts, top models and projects, and estimated costs cover the full scan.'
              )
            : t(
                'stats.usageDates.fullScanRankings',
                'Session counts, model breakdowns and top projects cover the full scan.'
              )}
        </p>
      ) : null}
      <div className="grid gap-3 xl:grid-cols-2">
        {overview.providers.map((provider) => (
          <ProviderUsageRow
            key={provider.id}
            provider={provider}
            totalTokens={overview.totalTokens}
            stateKnown={Boolean(knownProviders[provider.id])}
            onEnable={() => onEnableProvider(provider.id)}
          />
        ))}
      </div>
    </section>
  )
}
