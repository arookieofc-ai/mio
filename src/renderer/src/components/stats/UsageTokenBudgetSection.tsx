import { useMemo, useState } from 'react'
import { AlertTriangle, SlidersHorizontal } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Slider } from '../ui/slider'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatTokens, formatUsageMultiMetricDay as formatDayLabel } from './usage-formatters'
import {
  defaultTokenBudgetThreshold,
  projectTokenBudget,
  type TokenBudgetDayInput
} from './usage-token-budget-model'

type UsageTokenBudgetSectionProps = {
  days: readonly TokenBudgetDayInput[]
}

export function UsageTokenBudgetSection({ days }: UsageTokenBudgetSectionProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const peakTokens = useMemo(
    () => days.reduce((peak, day) => Math.max(peak, day.tokens), 0),
    [days]
  )
  const daysSignature = `${days.length}:${days[0]?.day ?? ''}:${days.at(-1)?.day ?? ''}:${peakTokens}`
  const [customThreshold, setCustomThreshold] = useState<{
    signature: string
    value: number
  } | null>(null)
  const threshold =
    customThreshold?.signature === daysSignature
      ? customThreshold.value
      : defaultTokenBudgetThreshold(days)
  const projection = useMemo(() => projectTokenBudget(days, threshold), [days, threshold])
  const sliderMax = Math.max(1, peakTokens > 0 ? Math.ceil(peakTokens * 1.25) : 100_000)
  const clampedThreshold = Math.min(threshold, sliderMax)
  const overflowDays = useMemo(
    () =>
      projection.days
        .filter((day) => day.exceeded)
        .sort((left, right) => right.overflow - left.overflow),
    [projection.days]
  )

  const updateThreshold = (next: number): void => {
    if (!Number.isFinite(next)) {
      return
    }
    setCustomThreshold({
      signature: daysSignature,
      value: Math.round(Math.min(sliderMax, Math.max(0, next)))
    })
  }

  return (
    <section className="@container rounded-lg border border-border/60 bg-card/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <h4 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
          <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">
            {t('auto.components.stats.UsageTokenBudgetSection.title', 'Daily token threshold')}
          </span>
        </h4>
        {projection.exceededCount > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums">
            <AlertTriangle className="size-3 shrink-0 text-chart-5" aria-hidden />
            {t('auto.components.stats.UsageTokenBudgetSection.exceededBadge', '{{count}} over', {
              count: projection.exceededCount
            })}
          </span>
        ) : (
          <Badge variant="outline" className="shrink-0">
            {t('auto.components.stats.UsageTokenBudgetSection.noneOver', 'Within threshold')}
          </Badge>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {t(
          'auto.components.stats.UsageTokenBudgetSection.description',
          'A historical what-if: how many recorded days would pass this threshold. Not a live context-window or provider rate limit.'
        )}
      </p>

      <div className="mt-3 grid grid-cols-1 divide-y divide-border/50 overflow-hidden rounded-lg border border-border/60 bg-muted/25 @sm:grid-cols-3 @sm:divide-x @sm:divide-y-0">
        <div className="flex items-baseline justify-between gap-3 px-3 py-2 @sm:block">
          <div className="shrink-0 text-2xs uppercase tracking-wider text-muted-foreground">
            {t('auto.components.stats.UsageTokenBudgetSection.exceededDays', 'Days over')}
          </div>
          <div className="font-mono text-lg font-semibold text-foreground tabular-nums @sm:mt-0.5">
            {projection.exceededCount}
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              / {projection.totalDays}
            </span>
          </div>
        </div>
        <div className="flex items-baseline justify-between gap-3 px-3 py-2 @sm:block">
          <div className="shrink-0 text-2xs uppercase tracking-wider text-muted-foreground">
            {t('auto.components.stats.UsageTokenBudgetSection.overflowTokens', 'Overflow tokens')}
          </div>
          <div className="font-mono text-lg font-semibold text-foreground tabular-nums @sm:mt-0.5">
            {formatTokens(projection.overflowTokens, intlLocale)}
          </div>
        </div>
        <div className="flex items-baseline justify-between gap-3 px-3 py-2 @sm:block">
          <div className="shrink-0 text-2xs uppercase tracking-wider text-muted-foreground">
            {t('auto.components.stats.UsageTokenBudgetSection.peakDay', 'Peak day')}
          </div>
          <div className="min-w-0 truncate text-right text-sm font-medium text-foreground tabular-nums @sm:mt-0.5 @sm:text-left">
            {projection.peakDay && projection.peakDay.tokens > 0
              ? `${formatDayLabel(projection.peakDay.day, intlLocale)} · ${formatTokens(projection.peakDay.tokens, intlLocale)}`
              : t('auto.components.stats.UsageTokenBudgetSection.noDays', 'No recorded days')}
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">
            {t('auto.components.stats.UsageTokenBudgetSection.thresholdLabel', 'Threshold')}
          </span>
          <span className="flex items-center gap-1.5">
            <Input
              type="number"
              inputMode="numeric"
              variant="code"
              density="compact"
              min={0}
              max={sliderMax}
              step={1}
              value={clampedThreshold}
              aria-label={t(
                'auto.components.stats.UsageTokenBudgetSection.thresholdInputAriaLabel',
                'Daily token threshold value'
              )}
              onChange={(event) => updateThreshold(Number(event.target.value))}
              className="w-24 text-right"
            />
            <span className="inline-flex h-7 shrink-0 items-center rounded-md border border-border/70 bg-muted/50 px-2 text-2xs font-medium text-muted-foreground tabular-nums">
              {t(
                'auto.components.stats.UsageTokenBudgetSection.thresholdReadout',
                '{{value}} / day',
                { value: formatTokens(clampedThreshold, intlLocale) }
              )}
            </span>
          </span>
        </div>
        <Slider
          min={0}
          max={sliderMax}
          step={Math.max(1, Math.round(sliderMax / 100))}
          value={[clampedThreshold]}
          aria-label={t(
            'auto.components.stats.UsageTokenBudgetSection.thresholdSliderAriaLabel',
            'Daily token threshold'
          )}
          thumbLabels={[
            t(
              'auto.components.stats.UsageTokenBudgetSection.thresholdSliderAriaLabel',
              'Daily token threshold'
            )
          ]}
          thumbValueLabels={[formatTokens(clampedThreshold, intlLocale)]}
          onValueChange={(value) => updateThreshold(value[0] ?? 0)}
        />
      </div>

      {overflowDays.length > 0 ? (
        <ul className="mt-4 space-y-2" aria-live="polite">
          {overflowDays.slice(0, 5).map((day) => (
            <li key={day.day} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-muted-foreground tabular-nums">
                {formatDayLabel(day.day, intlLocale)}
              </span>
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-chart-5/85"
                  style={{ width: `${(day.overflow / (overflowDays[0]?.overflow || 1)) * 100}%` }}
                />
              </div>
              <span className="w-16 shrink-0 text-right font-mono text-muted-foreground tabular-nums">
                +{formatTokens(day.overflow, intlLocale)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-xs text-muted-foreground">
          {t(
            'auto.components.stats.UsageTokenBudgetSection.allWithin',
            'Every recorded day is at or below this threshold.'
          )}
        </p>
      )}
    </section>
  )
}
