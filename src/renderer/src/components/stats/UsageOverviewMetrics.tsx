import { ArrowUpRight, Coins, DatabaseZap, Sparkles } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { StatCard } from './StatCard'
import { formatUsageCost, formatUsageTokens } from './usage-overview-model'
import type { UsageOverviewModel } from './usage-overview-types'

export function UsageOverviewMetrics({
  overview,
  fullScanCost
}: {
  overview: UsageOverviewModel
  fullScanCost: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const tokens = (value: number): string => formatUsageTokens(value, locale)
  const singleDay = overview.daily.length === 1 ? overview.daily[0] : null
  const input = overview.newInputTokens + overview.cacheTokens
  const writes = overview.cacheWriteTokens
  const reads = writes === null ? null : Math.max(0, overview.cacheTokens - writes)
  const hitRate = reads === null ? overview.cacheShare : input === 0 ? null : reads / input
  return (
    <div className="mt-4 grid grid-cols-2 gap-2 @xl:grid-cols-4 @2xl:gap-3">
      <StatCard
        label={t('auto.components.stats.UsageOverviewPane.3887b94ce5', 'Total tokens')}
        value={tokens(overview.totalTokens)}
        icon={<Sparkles />}
        detail={t('stats.metrics.input', '{{tokens}} input', { tokens: tokens(input) })}
      />
      <StatCard
        label={t('auto.components.stats.usage.overview.sections.7f270458af', 'Output')}
        value={tokens(overview.outputTokens)}
        icon={<ArrowUpRight />}
        detail={t('stats.metrics.reasoning', '{{tokens}} reasoning', {
          tokens: tokens(overview.reasoningTokens)
        })}
      />
      <StatCard
        label={
          reads === null
            ? t('auto.components.stats.UsageOverviewPane.70f36452d4', 'Cache share')
            : t('stats.metrics.cacheHit', 'Cache hit rate')
        }
        value={
          hitRate === null
            ? '—'
            : hitRate.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })
        }
        icon={<DatabaseZap />}
        detail={
          reads === null
            ? t('stats.metrics.cacheTotal', '{{tokens}} cached', {
                tokens: tokens(overview.cacheTokens)
              })
            : t('stats.metrics.cacheRead', '{{tokens}} read', { tokens: tokens(reads) })
        }
      />
      <StatCard
        label={
          fullScanCost
            ? t('stats.usageDates.fullScanCost', 'Est. cost (full scan)')
            : t('auto.components.stats.UsageOverviewPane.0eaf937335', 'Est. cost')
        }
        value={
          overview.estimatedCostUsd === null ? '—' : formatUsageCost(overview.estimatedCostUsd)
        }
        icon={<Coins />}
        detail={
          singleDay?.activityCount != null ? (
            <span
              title={t(
                'components.stats.usageMultiMetric.activityDescription',
                'Activity counts Claude turns and other providers’ usage events.'
              )}
            >
              {t('components.stats.usageMultiMetric.activity', 'Activity')} ·{' '}
              {singleDay.activityCount.toLocaleString(locale)}
            </span>
          ) : (
            <>
              {t('auto.components.stats.UsageOverviewPane.327603fe8b', 'Active days')} ·{' '}
              {overview.activeDays.toLocaleString(locale)}
            </>
          )
        }
      />
    </div>
  )
}
