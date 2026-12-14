import { useTranslate } from '@/i18n/use-translate'
import type {
  MagpieQuotaEntry,
  MagpieUsagePeriod,
  MagpieUsageSummary
} from '../../../../../shared/magpie/magpie-types'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { MagpieUsageBreakdown } from './MagpieUsageBreakdown'
import {
  formatMagpieCompactTokens as formatCompactTokens,
  formatMagpieCost as formatCost,
  formatMagpieTimestamp as formatTimestamp,
  formatMagpieUsageNumber as formatNumber
} from './magpie-usage-format'

const PERIOD_OPTIONS: readonly MagpieUsagePeriod[] = ['today', 'week', 'month', 'all']

function renderUsageMetric(
  label: string,
  value: React.JSX.Element,
  detail: string
): React.JSX.Element {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      {value}
      <div className="text-[11px] text-muted-foreground">{detail}</div>
    </div>
  )
}

type MagpieUsageQuotasCardProps = {
  period: MagpieUsagePeriod
  onPeriodChange: (period: MagpieUsagePeriod) => void
  usage: MagpieUsageSummary | null
  quotas: MagpieQuotaEntry[] | null
  usageLoading: boolean
  quotasLoading: boolean
  usageError: string | null
  quotasError: string | null
}

export function MagpieUsageQuotasCard({
  period,
  onPeriodChange,
  usage,
  quotas,
  usageLoading,
  quotasLoading,
  usageError,
  quotasError
}: MagpieUsageQuotasCardProps): React.JSX.Element {
  const t = useTranslate()

  const periodLabels: Record<MagpieUsagePeriod, string> = {
    today: t('settings.magpie.period.today', 'Today'),
    week: t('settings.magpie.period.week', 'Week'),
    month: t('settings.magpie.period.month', 'Month'),
    all: t('settings.magpie.period.all', 'All')
  }

  return (
    <div className="space-y-6">
      <SettingsGroup
        title={t('settings.magpie.usage.title', 'Gateway usage')}
        description={t(
          'settings.magpie.usage.description',
          'Requests and token totals routed through Magpie.'
        )}
        wrapAction
        action={
          <div className="flex flex-wrap gap-1">
            {PERIOD_OPTIONS.map((option) => (
              <Button
                key={option}
                size="xs"
                variant={period === option ? 'secondary' : 'ghost'}
                disabled={usageLoading}
                onClick={() => onPeriodChange(option)}
              >
                {periodLabels[option]}
              </Button>
            ))}
          </div>
        }
      >
        <div className="py-3">
          {usageError ? (
            <p role="alert" className="text-xs text-destructive">
              {usageError}
            </p>
          ) : !usage ? (
            <p className="text-xs text-muted-foreground">
              {usageLoading
                ? t('settings.magpie.usage.loading', 'Loading usage summary...')
                : t('settings.magpie.usage.empty', 'No usage data available.')}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {renderUsageMetric(
                  t('settings.magpie.usage.calls', 'Calls'),
                  <div className="text-sm font-semibold tabular-nums">
                    {formatNumber(usage.calls)}
                  </div>,
                  t('settings.magpie.usage.errorsRetried', '{{errors}} err · {{retried}} retried', {
                    errors: usage.errors,
                    retried: usage.retried
                  })
                )}
                {renderUsageMetric(
                  t('settings.magpie.usage.cost', 'Estimated cost'),
                  <div className="text-sm font-semibold tabular-nums">
                    {formatCost(usage.cost)}
                  </div>,
                  t('settings.magpie.usage.sessions', '{{count}} sessions', {
                    count: usage.sessionCount
                  })
                )}
                {renderUsageMetric(
                  t('settings.magpie.usage.tokensInOut', 'Input / Output'),
                  <div className="text-sm font-semibold tabular-nums">
                    {formatCompactTokens(usage.input)} / {formatCompactTokens(usage.output)}
                  </div>,
                  t('settings.magpie.usage.unpriced', '{{count}} unpriced', {
                    count: usage.unpriced
                  })
                )}
                {renderUsageMetric(
                  t('settings.magpie.usage.cacheReasoning', 'Cache / Reasoning'),
                  <div className="text-sm font-semibold tabular-nums">
                    {formatCompactTokens(usage.cacheRead + usage.cacheWrite)} /{' '}
                    {formatCompactTokens(usage.reasoning)}
                  </div>,
                  t('settings.magpie.usage.cacheSplit', '{{read}} read · {{write}} write', {
                    read: formatCompactTokens(usage.cacheRead),
                    write: formatCompactTokens(usage.cacheWrite)
                  })
                )}
              </div>
              <MagpieUsageBreakdown usage={usage} />
            </>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t('settings.magpie.quotas.title', 'Provider quotas')}
        description={t(
          'settings.magpie.quotas.description',
          'Live subscription windows, plan allowances, and balances reported by Magpie.'
        )}
      >
        {quotasError ? (
          <p role="alert" className="py-3 text-xs text-destructive">
            {quotasError}
          </p>
        ) : !quotas || quotas.length === 0 ? (
          <p className="py-3 text-xs text-muted-foreground">
            {quotasLoading
              ? t('settings.magpie.quotas.loading', 'Loading quotas...')
              : t('settings.magpie.quotas.empty', 'No active subscription quotas or balances.')}
          </p>
        ) : (
          quotas.map((entry) => {
            const resetSummary = entry.until ? formatTimestamp(entry.until) : null
            const servedSummary = entry.lastServedAt ? formatTimestamp(entry.lastServedAt) : null
            return (
              <div
                key={`${entry.provider}:${entry.kind ?? ''}:${entry.name}:${entry.user ?? ''}:${entry.plan ?? ''}`}
                data-settings-row=""
                className="space-y-2 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium">{entry.name}</span>
                    <Badge variant="outline">{entry.provider}</Badge>
                    {entry.plan ? <Badge variant="secondary">{entry.plan}</Badge> : null}
                    {entry.last ? (
                      <Badge variant="default">
                        {t('settings.magpie.quotas.lastServed', 'Last served')}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {entry.user ? <span>{entry.user}</span> : null}
                    {entry.balance ? <span className="font-mono">{entry.balance}</span> : null}
                  </div>
                </div>
                {entry.error ? <p className="text-xs text-destructive">{entry.error}</p> : null}
                {entry.windows.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {entry.windows.map((win) => {
                      const pct = Math.max(0, Math.min(100, win.used))
                      const resetsAt = win.resetsAt ? formatTimestamp(win.resetsAt) : null
                      return (
                        <div
                          key={win.name}
                          className="rounded-md border border-border/50 bg-background/30 px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium">{win.name}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {win.unlimited
                                ? t('settings.magpie.quotas.unlimited', 'Unlimited')
                                : (win.display ??
                                  t('settings.magpie.quotas.percentLeft', '{{percent}}% left', {
                                    percent: Math.round(win.remaining)
                                  }))}
                            </span>
                          </div>
                          {!win.unlimited ? (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          ) : null}
                          {resetsAt ? (
                            <div className="mt-1 text-[10px] text-muted-foreground">
                              {t('settings.magpie.quotas.resetsAt', 'Resets {{time}}', {
                                time: resetsAt
                              })}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}
                {resetSummary || servedSummary ? (
                  <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                    {resetSummary ? (
                      <span>
                        {t('settings.magpie.quotas.until', 'Valid until {{time}}', {
                          time: resetSummary
                        })}
                      </span>
                    ) : null}
                    {servedSummary ? (
                      <span>
                        {t('settings.magpie.quotas.servedAt', 'Served {{time}}', {
                          time: servedSummary
                        })}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </SettingsGroup>
    </div>
  )
}
