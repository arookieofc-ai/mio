import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpDown, RefreshCw, Repeat } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue,
  subscribeMagpieCache
} from '@/runtime/magpie/magpie-query-cache'
import { useMagpieAutoFailoverEnabled } from '@/runtime/magpie/magpie-auto-failover'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import { useResetCountdownClock } from '../usage/useResetCountdownClock'
import { AccountSwitchList } from './AccountSwitchList'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import { MagpieAgentRowContent } from './MagpieAgentRowContent'
import {
  getMagpieRosterSortLabel,
  MagpieAccountRowUsage,
  MagpieAccountSortButton
} from './MagpieAccountRowUsage'
import {
  groupMagpieAccountsByAgent,
  openMagpieAccountsSettings,
  parseMagpieAccountDisplay
} from './magpie-account-menu-format'
import {
  cycleMagpieRosterSortMode,
  reorderMagpieAgentOrder,
  sortMagpieAccounts,
  sortMagpieAgentGroups,
  useMagpieAccountSortMode,
  useMagpieRosterSort
} from './magpie-account-sorting'
import { collectMagpieResetTimestamps } from './magpie-account-usage-sync'
import {
  formatMagpieAccountTooltip,
  formatMagpieAccountWindowLines
} from './magpie-account-window-format'

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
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
  const intlLocale = useIntlLocale()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [accounts, setAccounts] = useState<MagpieSubscriptionAccount[] | null>(() =>
    getMagpieCachedValue<MagpieSubscriptionAccount[]>(buildTarget(environmentId), 'accounts')
  )
  const [loading, setLoading] = useState(() => accounts === null)
  const [busy, setBusy] = useState(false)
  const [draggingAgent, setDraggingAgent] = useState<string | null>(null)
  const [dragOverAgent, setDragOverAgent] = useState<string | null>(null)
  const mountedRef = useRef(true)

  const {
    mode: rosterSortMode,
    manualOrder,
    setMode: setRosterSortMode,
    setManualOrder
  } = useMagpieRosterSort()
  const [accountSortMode, setAccountSortMode] = useMagpieAccountSortMode()
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useMagpieAutoFailoverEnabled()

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

  const rawGroups = useMemo(
    () => groupMagpieAccountsByAgent(accounts ?? [], representedProviders),
    [accounts, representedProviders]
  )
  const now = useResetCountdownClock(collectMagpieResetTimestamps(accounts ?? []))
  const groups = useMemo(
    () => sortMagpieAgentGroups(rawGroups, rosterSortMode, manualOrder, now),
    [rawGroups, rosterSortMode, manualOrder, now]
  )

  if (!loading && groups.length === 0) {
    return null
  }

  const canReorder = groups.length > 1
  const rosterSortLabel = getMagpieRosterSortLabel(rosterSortMode, t)
  const rosterSortTitle = t('settings.magpie.sort.cycleRosterSort', 'Sort providers: {{mode}}', {
    mode: rosterSortLabel
  })

  return (
    <>
      <div className="border-t border-border/70" />
      <div className="flex items-center justify-between gap-2 px-3.5 pb-1 pt-2">
        <span className="text-2xs font-medium text-muted-foreground">
          {t('settings.magpie.switcher.heading', 'Magpie accounts')}
        </span>
        <div className="flex items-center gap-1.5">
          {canReorder ? (
            <button
              type="button"
              title={rosterSortTitle}
              aria-label={rosterSortTitle}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setRosterSortMode(cycleMagpieRosterSortMode(rosterSortMode, manualOrder.length > 0))
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ArrowUpDown className="size-3 shrink-0" />
              <span>{rosterSortLabel}</span>
            </button>
          ) : null}
          {loading ? <RefreshCw size={11} className="animate-spin text-muted-foreground" /> : null}
        </div>
      </div>
      {groups.length > 0 ? (
        <div className="max-h-[min(240px,35vh)] overflow-y-auto scrollbar-sleek">
          {groups.map((group) => {
            const sortedAccounts = sortMagpieAccounts(group.accounts, accountSortMode, now)
            const isDropTarget =
              dragOverAgent === group.agent &&
              draggingAgent !== null &&
              draggingAgent !== group.agent
            return (
              <div
                key={group.agent}
                draggable={canReorder}
                onDragStart={(event) => {
                  if (!canReorder) {
                    return
                  }
                  setDraggingAgent(group.agent)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', group.agent)
                }}
                onDragOver={(event) => {
                  if (!draggingAgent || draggingAgent === group.agent) {
                    return
                  }
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  if (dragOverAgent !== group.agent) {
                    setDragOverAgent(group.agent)
                  }
                }}
                onDragLeave={() => {
                  if (dragOverAgent === group.agent) {
                    setDragOverAgent(null)
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const fromAgent = draggingAgent || event.dataTransfer.getData('text/plain')
                  setDraggingAgent(null)
                  setDragOverAgent(null)
                  if (!fromAgent || fromAgent === group.agent) {
                    return
                  }
                  const nextOrder = reorderMagpieAgentOrder(
                    groups.map((item) => item.agent),
                    fromAgent,
                    group.agent
                  )
                  setManualOrder(nextOrder)
                }}
                onDragEnd={() => {
                  setDraggingAgent(null)
                  setDragOverAgent(null)
                }}
                className={cn(
                  draggingAgent === group.agent && 'opacity-50',
                  isDropTarget && 'border-t-2 border-ring'
                )}
              >
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="w-full items-center">
                    <MagpieAgentRowContent
                      group={group}
                      display={display}
                      mode={mode}
                      now={now}
                      draggable={canReorder}
                    />
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent
                    {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
                    collisionPadding={{ top: 8, bottom: 32, left: 8, right: 8 }}
                    scrollable
                    className="w-[400px] max-w-[calc(100vw-1rem)]"
                  >
                    <AccountSwitchList
                      heading={group.displayName}
                      headerAction={
                        sortedAccounts.length > 1 ? (
                          <MagpieAccountSortButton
                            mode={accountSortMode}
                            onChange={setAccountSortMode}
                          />
                        ) : undefined
                      }
                    >
                      {sortedAccounts.map((account) => {
                        const accountDisplay = parseMagpieAccountDisplay(account)
                        const detail = !account.on
                          ? accountDisplay.detail
                            ? `${accountDisplay.detail} · ${t('settings.magpie.accounts.off', 'off')}`
                            : t('settings.magpie.accounts.off', 'off')
                          : accountDisplay.detail
                        const windowLines = formatMagpieAccountWindowLines(
                          account.windows,
                          display,
                          now,
                          intlLocale,
                          t
                        )
                        const tooltip = formatMagpieAccountTooltip(
                          account,
                          display,
                          now,
                          intlLocale,
                          t
                        )
                        return (
                          <AccountSwitchRowItem
                            key={`${account.agent}:${account.user}`}
                            label={accountDisplay.label}
                            detail={detail}
                            tooltip={tooltip}
                            usageClassName="w-auto max-w-56"
                            active={account.active}
                            disabled={busy || account.active || !account.on}
                            onSelect={(event) => {
                              event.preventDefault()
                              if (!account.active && account.on) {
                                handleSwitch(account.agent, accountDisplay.target)
                              }
                            }}
                          >
                            <MagpieAccountRowUsage lines={windowLines} />
                          </AccountSwitchRowItem>
                        )
                      })}
                    </AccountSwitchList>
                    <DropdownMenuSeparator />
                    {sortedAccounts.length > 1 ? (
                      <DropdownMenuCheckboxItem
                        checked={autoFailoverEnabled}
                        onSelect={(event) => {
                          event.preventDefault()
                          setAutoFailoverEnabled(!autoFailoverEnabled)
                        }}
                      >
                        <Repeat className="size-3.5" />
                        {t(
                          'settings.magpie.accounts.autoSwitchOnExhausted',
                          'Auto-switch when quota runs out'
                        )}
                      </DropdownMenuCheckboxItem>
                    ) : null}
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
              </div>
            )
          })}
        </div>
      ) : null}
    </>
  )
}
