import { usageFailureMessage } from './usage-failure-message'
import { useUsageObservation } from '../../store/slices/usage/use-usage-observation'
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useAppStore } from '../../store'
import { Button } from '../ui/button'
import { SegmentedControl } from '../ui/segmented-control'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { UsageOverviewMetrics } from './UsageOverviewMetrics'
import { UsageDateRangePicker } from './UsageDateRangePicker'
import {
  ALL_USAGE_DATES,
  buildUsageWindow,
  clampUsageDateRange,
  getUsageDateBounds
} from './usage-date-range-model'
import { buildUsageOverview } from './usage-overview-model'
import { DailyIntensityGrid, TokenMixBar } from './usage-overview-sections'
import { UsageChangeSummarySection } from './UsageChangeSummarySection'
import { UsageOverviewProvidersSection } from './UsageOverviewProvidersSection'
import { UsageTokenBudgetSection } from './UsageTokenBudgetSection'
import { UsageTokenFlowCard } from './UsageTokenFlowCard'
import { UsageMultiMetricCompareCard } from './UsageMultiMetricCompareCard'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatUpdatedAt } from './usage-formatters'

export function UsageOverviewPane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const claudeFailure = useAppStore((state) => state.claudeUsageFailure)
  const claudeScanState = useAppStore((state) => state.claudeUsageScanState)
  const claudeSummary = useAppStore((state) => state.claudeUsageSummary)
  const claudeDaily = useAppStore((state) => state.claudeUsageDaily)
  const claudeModelBreakdown = useAppStore((state) => state.claudeUsageModelBreakdown)
  const codexFailure = useAppStore((state) => state.codexUsageFailure)
  const codexScanState = useAppStore((state) => state.codexUsageScanState)
  const codexSummary = useAppStore((state) => state.codexUsageSummary)
  const codexDaily = useAppStore((state) => state.codexUsageDaily)
  const codexModelBreakdown = useAppStore((state) => state.codexUsageModelBreakdown)
  const openCodeFailure = useAppStore((state) => state.openCodeUsageFailure)
  const openCodeScanState = useAppStore((state) => state.openCodeUsageScanState)
  const openCodeSummary = useAppStore((state) => state.openCodeUsageSummary)
  const openCodeDaily = useAppStore((state) => state.openCodeUsageDaily)
  const openCodeModelBreakdown = useAppStore((state) => state.openCodeUsageModelBreakdown)
  const museFailure = useAppStore((state) => state.museUsageFailure)
  const museScanState = useAppStore((state) => state.museUsageScanState)
  const museSummary = useAppStore((state) => state.museUsageSummary)
  const museDaily = useAppStore((state) => state.museUsageDaily)
  const museModelBreakdown = useAppStore((state) => state.museUsageModelBreakdown)
  const observeClaudeUsage = useAppStore((state) => state.observeClaudeUsage)
  const observeCodexUsage = useAppStore((state) => state.observeCodexUsage)
  const observeOpenCodeUsage = useAppStore((state) => state.observeOpenCodeUsage)
  const observeMuseUsage = useAppStore((state) => state.observeMuseUsage)
  const refreshClaudeUsage = useAppStore((state) => state.refreshClaudeUsage)
  const refreshCodexUsage = useAppStore((state) => state.refreshCodexUsage)
  const refreshOpenCodeUsage = useAppStore((state) => state.refreshOpenCodeUsage)
  const refreshMuseUsage = useAppStore((state) => state.refreshMuseUsage)
  const enableClaudeUsage = useAppStore((state) => state.enableClaudeUsage)
  const enableCodexUsage = useAppStore((state) => state.enableCodexUsage)
  const enableOpenCodeUsage = useAppStore((state) => state.enableOpenCodeUsage)
  const enableMuseUsage = useAppStore((state) => state.enableMuseUsage)
  const recordFeatureInteraction = useAppStore((state) => state.recordFeatureInteraction)

  const [scope, setScope] = useState<'mio' | 'all'>('mio')
  useUsageObservation(observeClaudeUsage, scope)
  useUsageObservation(observeCodexUsage, scope)
  useUsageObservation(observeOpenCodeUsage, scope)
  useUsageObservation(observeMuseUsage, scope)

  const input = useMemo(
    () => ({
      claude: {
        scanState: claudeScanState,
        summary: claudeSummary,
        daily: claudeDaily,
        modelBreakdown: claudeModelBreakdown
      },
      codex: {
        scanState: codexScanState,
        summary: codexSummary,
        daily: codexDaily,
        modelBreakdown: codexModelBreakdown
      },
      opencode: {
        scanState: openCodeScanState,
        summary: openCodeSummary,
        daily: openCodeDaily,
        modelBreakdown: openCodeModelBreakdown
      },
      muse: {
        scanState: museScanState,
        summary: museSummary,
        daily: museDaily,
        modelBreakdown: museModelBreakdown
      }
    }),
    [
      claudeDaily,
      claudeModelBreakdown,
      claudeScanState,
      claudeSummary,
      codexDaily,
      codexModelBreakdown,
      codexScanState,
      codexSummary,
      museDaily,
      museModelBreakdown,
      museScanState,
      museSummary,
      openCodeDaily,
      openCodeModelBreakdown,
      openCodeScanState,
      openCodeSummary
    ]
  )
  const fullOverview = useMemo(() => buildUsageOverview(input, t), [input, t])
  // StatsHostScope keys the pane's parent to the selected host.
  const [rangeChoice, setRangeChoice] = useState(ALL_USAGE_DATES)
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const next = new Date(today)
    next.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setToday(new Date()), next.getTime() - Date.now() + 100)
    return () => window.clearTimeout(timer)
  }, [today])
  const bounds = getUsageDateBounds(fullOverview.daily, today)
  const range = clampUsageDateRange(rangeChoice, bounds)
  const { startDay, endDay } = range
  const { overview, heatmapDays, windowNote } = useMemo(
    () => buildUsageWindow(fullOverview, input, { startDay, endDay }, today),
    [fullOverview, input, startDay, endDay, today]
  )
  const budgetDays = useMemo(
    () => overview.daily.map((entry) => ({ day: entry.day, tokens: entry.totalTokens })),
    [overview.daily]
  )
  const isScanning = overview.providers.some((provider) => provider.isScanning)

  const failures = [
    { name: 'Claude', message: usageFailureMessage(claudeFailure, t) },
    { name: 'Codex', message: usageFailureMessage(codexFailure, t) },
    { name: 'OpenCode', message: usageFailureMessage(openCodeFailure, t) },
    { name: 'Muse', message: usageFailureMessage(museFailure, t) }
  ]
  const failureGroups = new Map<string, string[]>()
  for (const { name, message } of failures) {
    if (message) {
      failureGroups.set(message, [...(failureGroups.get(message) ?? []), name])
    }
  }
  const knownProviders = {
    claude: claudeScanState,
    codex: codexScanState,
    opencode: openCodeScanState,
    muse: museScanState
  }
  const allProvidersKnown = Object.values(knownProviders).every(Boolean)
  const canRefresh =
    overview.hasAnyEnabledProvider ||
    failureGroups.size > 0 ||
    Object.values(knownProviders).some((state) => !state)

  const handleRefresh = (): void => {
    void Promise.all([
      claudeScanState?.enabled || claudeFailure || !claudeScanState
        ? refreshClaudeUsage()
        : Promise.resolve(),
      codexScanState?.enabled || codexFailure || !codexScanState
        ? refreshCodexUsage()
        : Promise.resolve(),
      openCodeScanState?.enabled || openCodeFailure || !openCodeScanState
        ? refreshOpenCodeUsage()
        : Promise.resolve(),
      museScanState?.enabled || museFailure || !museScanState
        ? refreshMuseUsage()
        : Promise.resolve()
    ])
  }

  return (
    <div className="space-y-4" data-testid="usage-overview-pane">
      <section className="@container">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">
              {t('auto.components.stats.UsageOverviewPane.c760c481c5', 'Usage Overview')}
            </h3>
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {formatUpdatedAt(overview.lastUpdatedAt, t, intlLocale)}
              {overview.hasPartialCost
                ? ` ${t(
                    'auto.components.stats.UsageOverviewPane.55c910f4f1',
                    '- some model prices are unavailable'
                  )}`
                : ''}
            </p>
            {[...failureGroups].map(([message, names]) => (
              <p key={message} role="alert" className="mt-1 text-xs text-destructive">
                {names.join(', ')}: {message}
              </p>
            ))}
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {overview.hasAnyEnabledProvider ? (
              <SegmentedControl
                size="xs"
                value={scope}
                options={[
                  {
                    value: 'mio',
                    label: t('stats.usageDates.mioOnly', 'Mio only'),
                    title: t(
                      'auto.components.stats.CodexUsagePane.201766b754',
                      'Mio worktrees only'
                    )
                  },
                  { value: 'all', label: t('stats.usageDates.allOnHost', 'All on host') }
                ]}
                onValueChange={setScope}
                ariaLabel={t('auto.components.stats.CodexUsagePane.6d68e8399a', 'Scope')}
              />
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={handleRefresh}
                  disabled={!canRefresh || isScanning}
                  aria-label={t(
                    'auto.components.stats.UsageOverviewPane.e06d1baf5c',
                    'Refresh usage overview'
                  )}
                >
                  <RefreshCw
                    className={`size-3.5 ${isScanning ? 'motion-safe:animate-spin' : ''}`}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('auto.components.stats.UsageOverviewPane.ca6bc5fded', 'Refresh')}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {allProvidersKnown && !overview.hasAnyEnabledProvider ? (
          <div className="mt-4 rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-5">
            <div className="max-w-xl space-y-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  {t('auto.components.stats.UsageOverviewPane.49405ccc8d', 'Start tracking tokens')}
                </h4>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    'auto.components.stats.UsageOverviewPane.6c00c46815',
                    'Enable a provider to scan local agent logs and build the combined token ledger.'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    recordFeatureInteraction('usage-tracking')
                    void enableClaudeUsage()
                  }}
                  disabled={!claudeScanState}
                >
                  {t('auto.components.stats.UsageOverviewPane.0ea0cae435', 'Enable Claude')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    recordFeatureInteraction('usage-tracking')
                    void enableCodexUsage()
                  }}
                  disabled={!codexScanState}
                >
                  {t('auto.components.stats.UsageOverviewPane.2f1ee2878b', 'Enable Codex')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    recordFeatureInteraction('usage-tracking')
                    void enableOpenCodeUsage()
                  }}
                  disabled={!openCodeScanState}
                >
                  {t('auto.components.stats.UsageOverviewPane.2d13e57f72', 'Enable OpenCode')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    recordFeatureInteraction('usage-tracking')
                    void enableMuseUsage()
                  }}
                  disabled={!museScanState}
                >
                  {t('auto.components.stats.UsageOverviewPane.enableMuse', 'Enable Muse')}
                </Button>
              </div>
            </div>
          </div>
        ) : overview.hasAnyEnabledProvider ? (
          <>
            <div className="mt-3">
              <UsageDateRangePicker
                range={range}
                bounds={bounds}
                today={today}
                onChange={setRangeChoice}
              />
            </div>
            <UsageOverviewMetrics overview={overview} fullScanCost={!!windowNote?.fullScanCost} />
            {overview.daily.length > 1 ? (
              <UsageMultiMetricCompareCard className="mt-4" days={overview.daily} />
            ) : null}

            {overview.hasAnyData ? (
              <div
                className={
                  heatmapDays.length > 1
                    ? 'mt-4 grid gap-4 @4xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]'
                    : 'mt-4'
                }
              >
                {heatmapDays.length > 1 ? (
                  <DailyIntensityGrid
                    days={heatmapDays}
                    bestDay={overview.bestDay}
                    isWindowed={Boolean(range.startDay)}
                  />
                ) : null}
                <TokenMixBar overview={overview} />
              </div>
            ) : range.startDay ? (
              <p className="mt-4 text-xs text-muted-foreground">
                {t(
                  'components.stats.usageMultiMetric.empty',
                  'No daily token activity in this range.'
                )}
              </p>
            ) : allProvidersKnown ? (
              <div className="mt-4 rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-5 text-sm text-muted-foreground">
                {t(
                  'auto.components.stats.UsageOverviewPane.noLocalUsageYet',
                  'No local Claude, Codex, OpenCode, or Muse usage found yet. The overview will populate after the next agent session writes token logs.'
                )}
              </div>
            ) : null}

            <UsageChangeSummarySection overview={fullOverview} />
            {overview.hasAnyData ? (
              <div className="mt-4 space-y-2">
                {windowNote?.fullScanProviderDetails ? (
                  <p className="text-xs text-muted-foreground">
                    {t('stats.usageDates.fullScanFlow', 'The model flow shows the full scan.')}
                  </p>
                ) : null}
                <UsageTokenFlowCard
                  providers={
                    windowNote?.fullScanProviderDetails
                      ? fullOverview.providers
                      : overview.providers
                  }
                />
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      {overview.hasAnyData ? <UsageTokenBudgetSection days={budgetDays} /> : null}

      <UsageOverviewProvidersSection
        overview={overview}
        allProvidersKnown={allProvidersKnown}
        fullScanProviderDetails={Boolean(windowNote?.fullScanProviderDetails)}
        fullScanCost={Boolean(windowNote?.fullScanCost)}
        knownProviders={knownProviders}
        onEnableProvider={(providerId) => {
          recordFeatureInteraction('usage-tracking')
          if (providerId === 'claude') {
            void enableClaudeUsage()
          } else if (providerId === 'codex') {
            void enableCodexUsage()
          } else if (providerId === 'opencode') {
            void enableOpenCodeUsage()
          } else {
            void enableMuseUsage()
          }
        }}
      />
    </div>
  )
}
