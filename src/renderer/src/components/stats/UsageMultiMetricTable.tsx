import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatUsageMultiMetricValue } from './usage-multi-metric-format'
import type { UsageMultiMetricKey, UsageMultiMetricProjection } from './usage-multi-metric-model'

type UsageMultiMetricTableProps = {
  projection: UsageMultiMetricProjection
  labelFor: (key: UsageMultiMetricKey) => string
}

export function UsageMultiMetricTable({
  projection,
  labelFor
}: UsageMultiMetricTableProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const tokensUnit = t('components.stats.usageMultiMetric.tokensUnit', 'tokens')
  const [open, setOpen] = useState(false)
  const shownSeries = projection.series.filter((series) =>
    projection.visibleKeys.includes(series.key)
  )

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="mt-2 flex w-full items-center gap-1.5 rounded-md py-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
        >
          <ChevronRight
            className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            aria-hidden
          />
          {t('components.stats.usageMultiMetric.showTable', 'Show data table')}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent animation="height">
        <div className="mt-1 max-h-80 overflow-auto scrollbar-sleek">
          <table className="min-w-full text-xs">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border/50 text-left text-muted-foreground">
                <th className="px-2 py-1.5 font-medium">
                  {t('components.stats.usageMultiMetric.day', 'Day')}
                </th>
                {shownSeries.map((series) => (
                  <th key={series.key} className="px-2 py-1.5 text-right font-medium">
                    {labelFor(series.key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {projection.points.map((point) => (
                <tr key={point.day} className="border-b border-border/40 last:border-b-0">
                  <td className="px-2 py-1.5 text-muted-foreground tabular-nums">{point.day}</td>
                  {shownSeries.map((series) => (
                    <td key={series.key} className="px-2 py-1.5 text-right tabular-nums">
                      {formatUsageMultiMetricValue(series.key, point.raw, intlLocale, tokensUnit)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
