import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatTokens } from './usage-formatters'
import { formatBucketRange, formatDayRange } from './usage-daily-bucket-labels'
import type { UsageChartBucket } from './usage-daily-chart-projection'
import type { UsageDailyPriorBucket } from './usage-daily-prior-period'
import { sumSeries, type UsageDailyTokenSeries } from './usage-daily-token-series'

type UsageDailyChartTableProps<T extends { day: string }> = {
  buckets: UsageChartBucket<T>[]
  visibleSeries: UsageDailyTokenSeries<T>[]
  comparePrior: boolean
  priorByKey: Map<string, UsageDailyPriorBucket>
  priorTotals: Map<string, number>
}

export function UsageDailyChartTable<T extends { day: string }>({
  buckets,
  visibleSeries,
  comparePrior,
  priorByKey,
  priorTotals
}: UsageDailyChartTableProps<T>): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [open, setOpen] = useState(false)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex w-full items-center gap-1.5 rounded-md py-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
        >
          <ChevronRight
            className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            aria-hidden
          />
          {t('auto.components.stats.UsageDailyTokenChart.showTable', 'Show data table')}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent animation="height">
        <div className="mt-2 overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="border-b border-border/60 text-left text-muted-foreground">
                <th className="px-2 py-1.5 font-medium">
                  {t('auto.components.stats.UsageDailyTokenChart.period', 'Period')}
                </th>
                {visibleSeries.map((item) => (
                  <th key={item.key} className="px-2 py-1.5 text-right font-medium">
                    {item.label}
                  </th>
                ))}
                <th className="px-2 py-1.5 text-right font-medium">
                  {t('auto.components.stats.UsageDailyTokenChart.total', 'Total')}
                </th>
                {comparePrior ? (
                  <th className="px-2 py-1.5 text-right font-medium">
                    {t('components.stats.usageDailyChart.priorTotal', 'Prior')}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {buckets.map((bucket) => {
                const prior = priorByKey.get(bucket.key)
                const priorTotal = priorTotals.get(bucket.key)
                return (
                  <tr key={bucket.key} className="border-b border-border/40 last:border-b-0">
                    <td className="px-2 py-1.5 text-muted-foreground">
                      {formatBucketRange(bucket)}
                      {bucket.isIncomplete
                        ? ` (${t('auto.components.stats.UsageDailyTokenChart.partial', 'partial')})`
                        : ''}
                      {comparePrior && prior ? (
                        <span className="ml-1 text-muted-foreground/80">
                          {t('components.stats.usageDailyChart.vsPriorRange', 'vs {{range}}', {
                            range: formatDayRange(prior.startDay, prior.endDay)
                          })}
                        </span>
                      ) : null}
                    </td>
                    {visibleSeries.map((item) => (
                      <td key={item.key} className="px-2 py-1.5 text-right tabular-nums">
                        {formatTokens(sumSeries(item, bucket.entries), intlLocale)}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                      {formatTokens(
                        visibleSeries.reduce(
                          (sum, item) => sum + sumSeries(item, bucket.entries),
                          0
                        ),
                        intlLocale
                      )}
                    </td>
                    {comparePrior ? (
                      <td className="px-2 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                        {priorTotal === undefined ? '—' : formatTokens(priorTotal, intlLocale)}
                      </td>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
