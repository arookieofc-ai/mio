import React, { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue,
  subscribeMagpieCache
} from '@/runtime/magpie/magpie-query-cache'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import { UsageBar, UsageValue } from '../usage/usage-meter'
import { AccountSwitchList } from './AccountSwitchList'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import {
  formatMagpieWindowSummary,
  getMagpieWindowUsedPercent,
  groupMagpieAccountsByAgent,
  openMagpieAccountsSettings,
  parseMagpieAccountDisplay,
  type MagpieAgentAccountGroup
} from './magpie-account-menu-format'

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

function MagpieAgentRowContent({
  group,
  display,
  mode
}: {
  group: MagpieAgentAccountGroup
  display: UsagePercentageDisplay
  mode: StatusBarUsageMode
}): React.JSX.Element {
  const activeDisplay = parseMagpieAccountDisplay(group.activeAccount)
  const measuredWindows = group.activeAccount.windows
    .map((window) => ({ window, usedPercent: getMagpieWindowUsedPercent(window) }))
    .filter(
      (
        entry
      ): entry is { window: (typeof group.activeAccount.windows)[number]; usedPercent: number } =>
        entry.usedPercent !== null
    )
  const primaryWindow = measuredWindows[0] ?? null
  const showDetails = mode === 'verbose' && measuredWindows.length > 0

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 px-1.5 py-0.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-[10px] font-semibold uppercase text-muted-foreground">
          {group.displayName.charAt(0)}
        </span>
        <span className="min-w-0 shrink truncate text-[13px] font-medium text-foreground">
          {group.displayName}
          {group.activeAccount.plan ? (
            <span className="font-normal text-muted-foreground"> · {group.activeAccount.plan}</span>
          ) : null}
        </span>
        {group.accounts.length > 1 ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums leading-none text-muted-foreground">
            {group.accounts.length}
          </span>
        ) : null}
        {showDetails ? (
          <span className="ml-auto min-w-0 truncate text-[11px] text-muted-foreground">
            {activeDisplay.label}
          </span>
        ) : primaryWindow ? (
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <UsageBar
              usedPercent={primaryWindow.usedPercent}
              display={display}
              className="h-[5px] w-[30px]"
            />
            <UsageValue
              usedPercent={primaryWindow.usedPercent}
              display={display}
              className="w-9 text-right text-[12px] font-medium"
            />
          </span>
        ) : (
          <span className="ml-auto min-w-0 truncate text-[11px] text-muted-foreground">
            {activeDisplay.label}
          </span>
        )}
      </div>
      {showDetails ? (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-[30px]">
          {measuredWindows.slice(0, 3).map(({ window, usedPercent }) => (
            <span
              key={window.name}
              title={window.display ?? undefined}
              className="flex shrink-0 items-center gap-1.5"
            >
              <span className="max-w-24 truncate text-[10px] text-muted-foreground">
                {window.name}
              </span>
              <UsageBar usedPercent={usedPercent} display={display} className="h-[5px] w-7" />
              <UsageValue usedPercent={usedPercent} display={display} className="text-[11px]" />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function MagpieUsageRosterSection({
  target,
  representedProviders,
  display,
  mode,
  onSwitched
}: {
  target: RuntimeClientTarget
  representedProviders: readonly string[]
  display: UsagePercentageDisplay
  mode: StatusBarUsageMode
  onSwitched?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [accounts, setAccounts] = useState<MagpieSubscriptionAccount[] | null>(() =>
    getMagpieCachedValue<MagpieSubscriptionAccount[]>(buildTarget(environmentId), 'accounts')
  )
  const [loading, setLoading] = useState(() => accounts === null)
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    const rpcTarget = buildTarget(environmentId)
    const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
    if (cached) {
      setAccounts(cached)
      setLoading(false)
    } else {
      setAccounts(null)
      setLoading(true)
    }
    const unsubscribe = subscribeMagpieCache(rpcTarget, 'accounts', () => {
      const next = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
      if (next && mountedRef.current) {
        setAccounts(next)
        setLoading(false)
      }
    })
    void loadMagpieCached({
      target: rpcTarget,
      sliceKey: 'accounts',
      loader: async () =>
        (await callRuntimeRpc<MagpieAccountsResponse>(rpcTarget, 'magpie.accounts', {})).accounts
    })
      .then((next) => {
        if (mountedRef.current) {
          setAccounts(next)
          setLoading(false)
        }
      })
      .catch(() => {
        if (mountedRef.current) {
          setLoading(false)
        }
      })
    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [environmentId])

  const handleSwitch = useCallback(
    (switchAgent: string, switchTarget: string) => {
      if (busy) {
        return
      }
      setBusy(true)
      const rpcTarget = buildTarget(environmentId)
      void callRuntimeRpc<MagpieAccountsResponse>(rpcTarget, 'magpie.switchAccount', {
        agent: switchAgent,
        target: switchTarget
      })
        .then((response) => {
          setMagpieCachedValue(rpcTarget, 'accounts', response.accounts)
          if (mountedRef.current) {
            setAccounts(response.accounts)
          }
          toast.success(t('settings.magpie.accounts.switched', 'Account switched.'))
          onSwitched?.()
        })
        .catch((cause: unknown) => {
          toast.error(cause instanceof Error ? cause.message : String(cause))
        })
        .finally(() => {
          if (mountedRef.current) {
            setBusy(false)
          }
        })
    },
    [busy, environmentId, onSwitched, t]
  )

  const handleRefreshSignIns = useCallback(() => {
    if (busy) {
      return
    }
    setBusy(true)
    const rpcTarget = buildTarget(environmentId)
    void callRuntimeRpc<MagpieAccountsResponse>(rpcTarget, 'magpie.refreshAccounts', {})
      .then((response) => {
        setMagpieCachedValue(rpcTarget, 'accounts', response.accounts)
        if (mountedRef.current) {
          setAccounts(response.accounts)
        }
        toast.success(t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.'))
        onSwitched?.()
      })
      .catch((cause: unknown) => {
        toast.error(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (mountedRef.current) {
          setBusy(false)
        }
      })
  }, [busy, environmentId, onSwitched, t])

  const groups = groupMagpieAccountsByAgent(accounts ?? [], representedProviders)
  if (!loading && groups.length === 0) {
    return null
  }

  return (
    <>
      <div className="border-t border-border/70" />
      <div className="flex items-center justify-between px-3.5 pb-1 pt-2">
        <span className="text-[11px] font-medium text-muted-foreground">
          {t('settings.magpie.switcher.heading', 'Magpie accounts')}
        </span>
        {loading ? <RefreshCw size={11} className="animate-spin text-muted-foreground" /> : null}
      </div>
      {groups.length > 0 ? (
        <div className="max-h-[min(240px,35vh)] overflow-y-auto scrollbar-sleek">
          {groups.map((group) => (
            <DropdownMenuSub key={group.agent}>
              <DropdownMenuSubTrigger className="w-full items-center">
                <MagpieAgentRowContent group={group} display={display} mode={mode} />
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
                collisionPadding={{ top: 8, bottom: 32, left: 8, right: 8 }}
                scrollable
                className="w-[360px] max-w-[calc(100vw-1rem)]"
              >
                <AccountSwitchList heading={group.displayName}>
                  {group.accounts.map((account) => {
                    const accountDisplay = parseMagpieAccountDisplay(account)
                    const detail = !account.on
                      ? accountDisplay.detail
                        ? `${accountDisplay.detail} · ${t('settings.magpie.accounts.off', 'off')}`
                        : t('settings.magpie.accounts.off', 'off')
                      : accountDisplay.detail
                    const windowSummary = formatMagpieWindowSummary(account.windows, display)
                    return (
                      <AccountSwitchRowItem
                        key={`${account.agent}:${account.user}`}
                        label={accountDisplay.label}
                        detail={detail}
                        active={account.active}
                        disabled={busy || account.active || !account.on}
                        onSelect={(event) => {
                          event.preventDefault()
                          if (!account.active && account.on) {
                            handleSwitch(account.agent, accountDisplay.target)
                          }
                        }}
                      >
                        {windowSummary ? (
                          <span className="block truncate text-right text-[11px] text-muted-foreground tabular-nums">
                            {windowSummary}
                          </span>
                        ) : null}
                      </AccountSwitchRowItem>
                    )
                  })}
                </AccountSwitchList>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={busy}
                  onSelect={(event) => {
                    event.preventDefault()
                    handleRefreshSignIns()
                  }}
                >
                  <RefreshCw className="size-3.5" />
                  {t('settings.magpie.accounts.refreshSignIns', 'Refresh sign-ins')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    openMagpieAccountsSettings(buildTarget(environmentId))
                  }}
                >
                  {t('settings.magpie.switcher.manageInMagpie', 'Manage in Magpie Gateway…')}
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ))}
        </div>
      ) : null}
    </>
  )
}
