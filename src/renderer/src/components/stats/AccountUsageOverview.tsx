import { useMemo, useState } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useTranslate } from '@/i18n/use-translate'
import { useInactiveAccountUsage } from '@/lib/provider-accounts/use-inactive-account-usage'
import {
  accountOwnerFor,
  wslHostDistroForTarget
} from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { useAppStore } from '@/store'
import { normalizeUsagePercentageDisplay } from '../../../../shared/agent-usage/display/usage-percentage-display'
import { useAccountOwnerUsage } from '../status-bar/usage/use-owner-usage-rate-limits'
import { describeUnverifiableOwner } from '../status-bar/usage/owner-usage-rate-limits'
import { UsageDisplayToggle } from '../status-bar/usage/usage-meter'
import {
  UsageAccountRefreshButton,
  useUsageAccountRefresh
} from '../settings/accounts/usage/UsageAccountSection'
import { Button } from '../ui/button'
import { buildAccountUsageGroups } from './account-usage-rows'
import { AccountUsageList } from './AccountUsageList'

export function AccountUsageOverview({ hostName }: { hostName: string | null }): React.JSX.Element {
  const t = useTranslate()
  const host = useAppStore((s) => s.statsHost)
  const target =
    host.kind === 'local' && isWebClientLocation()
      ? { kind: 'environment' as const, environmentId: 'active' }
      : host
  const distro = useAppStore((s) => wslHostDistroForTarget(target, s.runtimeEnvironments))
  const owner = accountOwnerFor(target, distro)
  const settings = useAppStore((s) => (owner.target.kind === 'local' ? s.settings : null))
  const localUsage = useAppStore((s) => s.rateLimits)
  const display = normalizeUsagePercentageDisplay(useAppStore((s) => s.usagePercentageDisplay))
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const { accounts, rateLimits, remoteOwner, remoteUnreachable, refreshRemote } =
    useAccountOwnerUsage(owner, localUsage, hostName)
  useInactiveAccountUsage(target.kind === 'local')
  const [failed, setFailed] = useState(false)
  const refresh = useUsageAccountRefresh(async () => {
    setFailed(false)
    const onFailure = (): void => setFailed(true)
    if (refreshRemote) {
      await refreshRemote(onFailure).catch(onFailure)
      return
    }
    const store = useAppStore.getState()
    await Promise.all([
      store.refreshRateLimits(onFailure),
      store.fetchInactiveClaudeAccountUsage(onFailure),
      store.fetchInactiveCodexAccountUsage(onFailure)
    ])
  })
  const streamed = owner.target.kind === 'environment'
  const loading = streamed && !accounts && !remoteUnreachable
  const unavailable = streamed && !loading && (remoteUnreachable || !accounts?.rateLimits)
  const groups = useMemo(
    () =>
      loading || unavailable
        ? []
        : buildAccountUsageGroups(rateLimits, settings, accounts, t, distro),
    [loading, unavailable, rateLimits, settings, accounts, t, distro]
  )
  const waitingForDistro =
    !!distro &&
    [rateLimits.codex, rateLimits.claude].some((limits) => limits?.status === 'fetching')
  const distroError =
    distro &&
    [rateLimits.codex, rateLimits.claude].find((limits) => limits?.usageMetadata?.unverifiableOwner)
      ?.error
  return (
    <section className="space-y-2" aria-busy={refresh.refreshing || loading || waitingForDistro}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{t('stats.quota.title', 'Account quotas')}</h4>
        <div className="flex flex-wrap items-center gap-1">
          {groups.length > 0 ? <UsageDisplayToggle /> : null}
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => openSettingsTarget({ pane: 'accounts', repoId: null, hostScope: host })}
          >
            {t('stats.quota.manage', 'Manage accounts')}
          </Button>
          <UsageAccountRefreshButton
            label={t('auto.components.stats.UsageOverviewPane.ca6bc5fded', 'Refresh')}
            {...refresh}
          />
        </div>
      </div>
      {failed || (distroError && groups.length > 0) ? (
        <p role="alert" className="text-xs text-status-warning-text">
          {distroError || t('auto.components.status.bar.tooltip.e740f92596', 'Refresh failed')}
        </p>
      ) : null}
      {groups.length ? (
        <AccountUsageList groups={groups} display={display} />
      ) : (
        <p
          role="status"
          className="rounded-lg border border-dashed border-border/60 px-3 py-4 text-xs text-muted-foreground"
        >
          {loading || waitingForDistro
            ? t('auto.components.status.bar.UsageRosterPanel.loadingUsage', 'Loading usage…')
            : unavailable && remoteOwner
              ? describeUnverifiableOwner(
                  remoteOwner.label,
                  remoteUnreachable ? 'unreachable' : 'usage-not-published',
                  t
                )
              : distroError ||
                t(
                  'stats.quota.empty',
                  'No account quotas reported. API accounts may only report token usage.'
                )}
        </p>
      )}
    </section>
  )
}
