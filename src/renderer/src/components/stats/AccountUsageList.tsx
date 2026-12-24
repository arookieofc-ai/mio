import { useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { isCodexUsageSignInRequired } from '../../../../shared/agent-accounts/codex/codex-auth-errors'
import { accountQuotaAverages } from '@/lib/provider-accounts/account-quota-windows'
import {
  getProviderDisplayName,
  getUsageWindowSections
} from '../../../../shared/agent-usage/display/usage-provider-windows'
import { getBlockedUsageWindows } from '../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import type { UsagePercentageDisplay } from '../../../../shared/agent-usage/display/usage-percentage-display'
import { ProviderIcon } from '../status-bar/usage/provider-usage-panel'
import { ProviderExtraUsageSection } from '../status-bar/usage/provider-extra-usage-section'
import { AccountQuotaMeter } from '../status-bar/usage/AccountQuotaMeter'
import { formatBlockedUsageReason } from '../status-bar/usage/usage-blocked-reason'
import { usedSections } from '../status-bar/usage/usage-headline-sections'
import { formatWindowLabel } from '../status-bar/usage/rate-limit-window-localized-label'
import { formatLocalizedResetDuration, validResetAt } from '../status-bar/usage/usage-reset-caption'
import { getUsageRosterRowState } from '../status-bar/usage/usage-roster-row-state'
import { formatPlanLabel } from '../status-bar/usage/usage-roster-formatting'
import { useResetCountdownClock } from '../status-bar/usage/useResetCountdownClock'
import { Button } from '../ui/button'
import {
  hasAccountBalance,
  type AccountUsageGroup,
  type AccountUsageRow
} from './account-usage-rows'

function AccountUsageLine({
  row,
  display,
  now,
  showIcon
}: {
  row: AccountUsageRow
  showIcon?: boolean
  display: UsagePercentageDisplay
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const limits = row.limits
  const stale = limits?.status === 'error'
  const fetching = row.fetching || limits?.status === 'fetching'
  const plan = formatPlanLabel(limits?.planType, limits?.provider)
  const sections = limits ? usedSections(limits, t) : []
  const blocked = limits ? getBlockedUsageWindows(limits) : null
  const extra = limits?.extraUsage
  const hasBalance = limits && hasAccountBalance(limits)
  const resetCredits = limits?.rateLimitResetCredits?.availableCount
  const needsSignIn = row.needsSignIn || (stale && isCodexUsageSignInRequired(limits))
  const hasData =
    !needsSignIn &&
    limits &&
    limits.status !== 'unavailable' &&
    (sections.length > 0 || hasBalance || !!resetCredits)
  const loading = t('auto.components.status.bar.UsageRosterPanel.loadingUsage', 'Loading usage…')
  const status = needsSignIn
    ? t('auto.components.settings.AccountsPane.589eba1eee', 'Needs re-auth')
    : fetching
      ? loading
      : limits
        ? getUsageRosterRowState(limits, false, t).statusLabel
        : t('auto.components.status.bar.UsageRosterPanel.noUsageData', 'No usage data')
  const updatedAt = validResetAt(limits?.updatedAt)
  const updated = updatedAt ? new Date(updatedAt) : null
  return (
    <div className="grid min-w-0 items-center gap-2 px-3 py-3 text-xs @lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @lg:gap-5">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1.5">
          {limits && showIcon ? <ProviderIcon provider={limits.provider} size={14} /> : null}
          <span className="truncate font-medium" title={row.label}>
            {row.label}
          </span>
          {row.active ? (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
              {t('auto.components.settings.AccountsPane.e74831fb6b', 'Active')}
            </span>
          ) : null}
          {fetching && hasData ? (
            <Loader2 className="size-3 shrink-0 motion-safe:animate-spin" aria-label={loading} />
          ) : null}
        </div>
        <div className="flex flex-wrap gap-x-2 text-muted-foreground">
          {plan ? <span>{plan}</span> : null}
          {updated && hasData ? (
            <time title={updated.toLocaleString(locale)}>
              {t('auto.components.status.bar.tooltip.updatedAgo', 'Updated {{time}}', {
                time: updated.toLocaleString(locale, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              })}
            </time>
          ) : null}
        </div>
        {stale && hasData ? (
          <p className="text-status-warning-text">
            {t(
              'auto.components.status.bar.tooltip.a9a318b7a3',
              'Refresh failed — showing cached data'
            )}
          </p>
        ) : null}
      </div>
      {limits && hasData ? (
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] items-start gap-x-4 gap-y-3">
          {sections.map(({ label, window }) => (
            <AccountQuotaMeter
              key={`${label}:${window.windowMinutes}`}
              label={label}
              window={window}
              display={display}
              now={now}
              stale={stale}
              blockedReason={formatBlockedUsageReason(limits, blocked?.get(window), now, t)}
            />
          ))}
          {resetCredits ? (
            <span className="col-span-full text-muted-foreground">
              {t(
                'auto.components.status.bar.tooltip.rateLimitResetsAvailable',
                '{{count}} rate-limit resets available',
                {
                  count: resetCredits,
                  defaultValue_one: '{{count}} rate-limit reset available'
                }
              )}
            </span>
          ) : null}
          {hasBalance && extra ? (
            <div className="col-span-full">
              <ProviderExtraUsageSection
                provider={limits.provider}
                balance={extra}
                textClass="text-foreground"
                mutedClass="text-muted-foreground"
                faintClass="text-muted-foreground"
                emptyBarClass="bg-foreground/10"
                usagePercentageDisplay={display}
              />
            </div>
          ) : null}
        </div>
      ) : (
        <span className="text-muted-foreground">{status}</span>
      )}
    </div>
  )
}

const VISIBLE_ACCOUNTS = 3

function AccountUsageSection({
  group,
  display,
  now
}: {
  group: AccountUsageGroup
  display: UsagePercentageDisplay
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [expanded, setExpanded] = useState(false)
  const rows = expanded ? group.rows : group.rows.slice(0, VISIBLE_ACCOUNTS)
  const averages = accountQuotaAverages(
    group.rows.flatMap((row) => (row.limits && !row.needsSignIn ? [row.limits] : [])),
    now
  )
  const provider = getProviderDisplayName(group.provider)
  return (
    <section className="min-w-0 divide-y divide-border/60">
      {!group.providerOnly ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted/30 px-3 py-2 text-xs">
          <h5 className="flex items-center gap-1.5 font-semibold">
            <ProviderIcon provider={group.provider} size={14} />
            {provider} {group.runtimeLabel}
          </h5>
          {averages.length > 0 ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-muted-foreground">
              <span>{t('stats.quota.average', 'Average available')}</span>
              {averages.map((average) => {
                const next = formatLocalizedResetDuration(average.nextReset, now, locale)
                const hint = next
                  ? t('stats.quota.next', 'Next reset in {{duration}}', { duration: next })
                  : undefined
                return (
                  <span key={average.id} className="tabular-nums" title={hint}>
                    {average.plan} {formatWindowLabel(average.minutes)}{' '}
                    <strong className="font-medium text-foreground">{average.remaining}%</strong>{' '}
                    {t('stats.quota.count', '({{count}} accounts)', { count: average.count })}
                  </span>
                )
              })}
            </div>
          ) : null}
        </div>
      ) : null}
      {rows.map((row) => (
        <AccountUsageLine
          key={row.id}
          row={row}
          display={display}
          now={now}
          showIcon={group.providerOnly}
        />
      ))}
      {group.rows.length > VISIBLE_ACCOUNTS ? (
        <Button
          variant="ghost-muted"
          size="xs"
          className="w-full"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t('stats.quota.collapse', 'Show fewer accounts')
            : t('stats.quota.expand', 'Show all {{count}} accounts', { count: group.rows.length })}
          <ChevronDown className={expanded ? 'size-3 rotate-180' : 'size-3'} aria-hidden />
        </Button>
      ) : null}
    </section>
  )
}

export function AccountUsageList({
  groups,
  display
}: {
  groups: AccountUsageGroup[]
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const resets = groups.flatMap(({ rows }) =>
    rows.flatMap(({ limits }) =>
      limits ? getUsageWindowSections(limits).map(({ window }) => window?.resetsAt) : []
    )
  )
  const now = useResetCountdownClock(resets)
  return (
    <div className="@container divide-y divide-border overflow-hidden rounded-lg border border-border/60 bg-card/40">
      {groups.map((group) => (
        <AccountUsageSection key={group.key} group={group} now={now} display={display} />
      ))}
    </div>
  )
}
