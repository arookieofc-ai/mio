import { AlertCircle, ChevronRight } from 'lucide-react'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { ProviderIcon } from '../status-bar/usage/provider-usage-panel'
import { ProviderModelBreakdown } from './ProviderModelBreakdown'
import { formatUsageCost, formatUsageTokens } from './usage-overview-model'
import { formatUsageMultiMetricDay as formatDayLabel } from './usage-formatters'
import type {
  UsageOverviewDailyPoint,
  UsageOverviewModel,
  UsageProviderId,
  UsageProviderOverview
} from './usage-overview-types'
import { getIntlLocale, translate } from '@/i18n/i18n'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { useState } from 'react'

const INTENSITY_CLASS: Record<UsageOverviewDailyPoint['intensity'], string> = {
  0: 'border-border/50 bg-muted/40',
  1: 'border-chart-1/20 bg-chart-1/20',
  2: 'border-chart-1/35 bg-chart-1/42',
  3: 'border-chart-1/50 bg-chart-1/68',
  4: 'border-chart-1/70 bg-chart-1/90'
}

const PROVIDER_SHARE_BAR_CLASS: Record<UsageProviderId, string> = {
  claude: 'bg-chart-1',
  codex: 'bg-chart-3',
  opencode: 'bg-chart-2',
  muse: 'bg-chart-4'
}

function sessionCountLabel(
  sessions: number,
  t: Translate = translate,
  intlLocale: string = getIntlLocale()
): string {
  return t('auto.components.stats.usage.overview.sections.sessionCount', '{{formatted}} sessions', {
    count: sessions,
    formatted: sessions.toLocaleString(intlLocale),
    defaultValue_one: '{{formatted}} session'
  })
}

function activityCountLabel(
  provider: UsageProviderOverview,
  t: Translate = translate,
  intlLocale: string = getIntlLocale()
): string {
  const count = provider.activityCount
  if (provider.activityLabel === 'turns') {
    return t('auto.components.stats.usage.overview.sections.turnCount', '{{formatted}} turns', {
      count,
      formatted: count.toLocaleString(intlLocale),
      defaultValue_one: '{{formatted}} turn'
    })
  }
  return t('auto.components.stats.usage.overview.sections.eventCount', '{{formatted}} events', {
    count,
    formatted: count.toLocaleString(intlLocale),
    defaultValue_one: '{{formatted}} event'
  })
}

function providerSessionsSummary(
  provider: UsageProviderOverview,
  t: Translate = translate,
  intlLocale?: string
): string {
  return t(
    'auto.components.stats.usage.overview.sections.sessionsAndActivity',
    '{{sessions}} - {{activity}}',
    {
      sessions: sessionCountLabel(provider.sessions, t, intlLocale),
      activity: activityCountLabel(provider, t, intlLocale)
    }
  )
}

export function TokenMixBar({ overview }: { overview: UsageOverviewModel }): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const segments = [
    {
      key: 'new-input',
      label: t('auto.components.stats.usage.overview.sections.9365b14a4e', 'New input'),
      value: overview.newInputTokens,
      className: 'bg-chart-1',
      dotClassName: 'bg-chart-1'
    },
    {
      key: 'output',
      label: t('auto.components.stats.usage.overview.sections.7f270458af', 'Output'),
      value: overview.outputTokens,
      className: 'bg-chart-3',
      dotClassName: 'bg-chart-3'
    },
    {
      key: 'cache',
      label: t('auto.components.stats.usage.overview.sections.0015facc1f', 'Cache'),
      value: overview.cacheTokens,
      className: 'bg-foreground/15',
      dotClassName: 'bg-muted-foreground/60'
    }
  ]
  // Codex cached input is already part of input; use normalized new/cache buckets to avoid double-counting.
  const mixTotal = segments.reduce((sum, segment) => sum + segment.value, 0)

  return (
    <section className="rounded-lg border border-border/60 bg-card/40 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.usage.overview.sections.4ff104da47', 'Token mix')}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t(
              'auto.components.stats.usage.overview.sections.3bc4a01b24',
              'Combined input, output, and cache tokens across enabled providers.'
            )}
          </p>
        </div>
        {overview.reasoningTokens > 0 ? (
          <Badge variant="outline">
            <span className="tabular-nums">
              {formatUsageTokens(overview.reasoningTokens, intlLocale)}{' '}
              {t('auto.components.stats.usage.overview.sections.e65084cb4b', 'reasoning')}
            </span>
          </Badge>
        ) : null}
      </div>

      {mixTotal > 0 ? (
        <div
          className="flex h-2.5 gap-px overflow-hidden rounded-full bg-muted/70"
          aria-label={t(
            'auto.components.stats.usage.overview.sections.3a795542fa',
            'Combined token mix'
          )}
        >
          {segments.map((segment) =>
            segment.value > 0 ? (
              <div
                key={segment.key}
                className={segment.className}
                style={{ width: `${(segment.value / mixTotal) * 100}%` }}
                aria-label={t(
                  'auto.components.stats.usage.overview.sections.32330a6e66',
                  '{{value0}}: {{value1}} tokens',
                  {
                    value0: segment.label,
                    value1: segment.value.toLocaleString(intlLocale)
                  }
                )}
              />
            ) : null
          )}
        </div>
      ) : (
        <div className="h-3 rounded-full border border-dashed border-border/60 bg-muted/40" />
      )}

      <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
        {segments.map((segment) => (
          <div key={segment.key} className="flex min-w-0 items-center gap-2">
            <span className={`size-2 shrink-0 rounded-full ${segment.dotClassName}`} />
            <span className="min-w-0 truncate tabular-nums">
              {segment.label}: {formatUsageTokens(segment.value, intlLocale)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

export function DailyIntensityGrid({
  days,
  bestDay,
  isWindowed = false
}: {
  days: UsageOverviewDailyPoint[]
  bestDay: UsageOverviewDailyPoint | null
  isWindowed?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  return (
    <section className="rounded-lg border border-border/60 bg-card/40 p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t('auto.components.stats.usage.overview.sections.69e2b50427', 'Daily intensity')}
          </h4>
          <p className="text-xs text-muted-foreground">
            {isWindowed
              ? t('stats.usageDates.heatmapWindow', 'Token activity in the displayed days.')
              : t(
                  'auto.components.stats.usage.overview.sections.recentCombinedActivity',
                  'Recent combined Claude, Codex, OpenCode, and Muse token activity.'
                )}
          </p>
        </div>
        {bestDay && bestDay.totalTokens > 0 ? (
          <Badge variant="outline">
            {t('auto.components.stats.usage.overview.sections.c424eb3f8e', 'Best:')}
            <span className="tabular-nums">{formatDayLabel(bestDay.day, intlLocale)}</span>
          </Badge>
        ) : null}
      </div>

      <div
        className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(21,minmax(0,1fr))]"
        aria-label={
          isWindowed
            ? t('stats.usageDates.heatmapLabel', 'Daily token activity heatmap')
            : t(
                'auto.components.stats.usage.overview.sections.52d9221dc0',
                'Recent token activity heatmap'
              )
        }
      >
        {days.map((day) => (
          <div
            key={day.day}
            className={`aspect-square min-h-3 rounded-[2px] border ${INTENSITY_CLASS[day.intensity]}`}
            aria-label={t(
              'auto.components.stats.usage.overview.sections.32330a6e66',
              '{{value0}}: {{value1}} tokens',
              { value0: day.day, value1: day.totalTokens.toLocaleString(intlLocale) }
            )}
          />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
        <span>{formatDayLabel(days[0]?.day ?? '', intlLocale)}</span>
        <div className="flex items-center gap-1">
          <span>{t('auto.components.stats.usage.overview.sections.1dd166c920', 'Less')}</span>
          {[0, 1, 2, 3, 4].map((intensity) => (
            <span
              key={intensity}
              aria-hidden="true"
              className={`size-2 rounded-[2px] border ${INTENSITY_CLASS[intensity as UsageOverviewDailyPoint['intensity']]}`}
            />
          ))}
          <span>{t('auto.components.stats.usage.overview.sections.f6df0d7d6d', 'More')}</span>
        </div>
        <span>{formatDayLabel(days.at(-1)?.day ?? '', intlLocale)}</span>
      </div>
    </section>
  )
}

export function ProviderUsageRow({
  provider,
  totalTokens,
  onEnable,
  stateKnown = true
}: {
  provider: UsageProviderOverview
  totalTokens: number
  onEnable: () => void
  stateKnown?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [open, setOpen] = useState(false)
  const share = totalTokens > 0 ? provider.totalTokens / totalTokens : 0
  const status = provider.enabled
    ? provider.isScanning
      ? t('auto.components.stats.usage.overview.sections.statusScanning', 'Scanning')
      : t('auto.components.stats.usage.overview.sections.statusEnabled', 'Enabled')
    : t('auto.components.stats.usage.overview.sections.statusOff', 'Off')
  const statusVariant = provider.enabled ? 'secondary' : 'outline'
  const hasModels = provider.models.length > 0
  const canExpand = provider.enabled && provider.hasData && hasModels

  const summary = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <ProviderIcon provider={provider.id} />
            <h5 className="truncate text-sm font-semibold text-foreground">{provider.label}</h5>
            <Badge variant={statusVariant}>{stateKnown ? status : '—'}</Badge>
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {provider.topModel ??
              t('auto.components.stats.usage.overview.sections.3de9bf87fc', 'No model yet')}
            {provider.topProject ? ` - ${provider.topProject}` : ''}
          </p>
        </div>
        {!provider.enabled ? (
          <Button variant="outline" size="xs" onClick={onEnable} disabled={!stateKnown}>
            {t('auto.components.stats.usage.overview.sections.57d1448ef8', 'Enable')}
          </Button>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
        <span>
          {t('auto.components.stats.usage.overview.sections.tokenTotal', '{{tokens}} tokens', {
            tokens: formatUsageTokens(provider.totalTokens, intlLocale)
          })}
        </span>
        <span>{providerSessionsSummary(provider, t, intlLocale)}</span>
        <span>{formatUsageCost(provider.estimatedCostUsd)}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full ${PROVIDER_SHARE_BAR_CLASS[provider.id]}`}
          style={{
            width: `${Math.max(share * 100, provider.totalTokens > 0 ? 2 : 0)}%`
          }}
        />
      </div>
      {provider.lastScanError ? (
        <p className="mt-2 flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="size-3" />
          {provider.lastScanError}
        </p>
      ) : null}
    </>
  )

  if (!canExpand) {
    return <div className="rounded-lg border border-border/60 bg-card/40 p-3">{summary}</div>
  }

  return (
    <div className="rounded-lg border border-border/60 bg-card/40 p-3">
      <Collapsible open={open} onOpenChange={setOpen}>
        {summary}
        <CollapsibleTrigger asChild>
          <Button variant="ghost-muted" size="xs" className="mt-2 -ml-2" aria-expanded={open}>
            <ChevronRight
              className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
              aria-hidden
            />
            {open
              ? t('auto.components.stats.usage.overview.sections.hideModels', 'Hide models')
              : t('auto.components.stats.usage.overview.sections.showModels', 'Show models')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent animation="height">
          <ProviderModelBreakdown
            providerId={provider.id}
            providerLabel={provider.label}
            models={provider.models}
          />
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
