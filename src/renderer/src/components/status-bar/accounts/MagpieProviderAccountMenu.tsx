import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { RefreshCw, Repeat, UserPlus } from 'lucide-react'
import { DropdownMenuCheckboxItem, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getMagpieCachedValue, subscribeMagpieCache } from '@/runtime/magpie/magpie-query-cache'
import { useMagpieAutoFailoverEnabled } from '@/runtime/magpie/magpie-auto-failover'
import { useAppStore } from '@/store/index'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { MagpieSubscriptionAccount } from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { ProviderDetailsMenu } from '../usage/ProviderDetailsMenu'
import { useResetCountdownClock } from '../usage/useResetCountdownClock'
import { AccountSwitchSection } from './AccountSwitchList'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import { providerChatAccountControl, type ChatAccountAction } from './ProviderAccountChatButton'
import { MagpieAccountRowUsage, MagpieAccountSortButton } from './MagpieAccountRowUsage'
import {
  filterMagpieAccountsForAgent,
  openMagpieAccountsSettings,
  parseMagpieAccountDisplay
} from './magpie-account-menu-format'
import { sortMagpieAccounts, useMagpieAccountSortMode } from './magpie-account-sorting'
import {
  collectMagpieResetTimestamps,
  reconcileMagpieAccountsWithProvider
} from './magpie-account-usage-sync'
import {
  formatMagpieAccountTooltip,
  formatMagpieAccountWindowLines
} from './magpie-account-window-format'
import {
  loadAgentAccounts,
  runRefreshAccountsAction,
  runSwitchAccountAction
} from './magpie-account-menu-actions'

export function MagpieProviderAccountMenu({
  agent,
  target,
  provider,
  iconOnly = false,
  asSubmenu = false,
  triggerContent,
  chatAction,
  onSwitched
}: {
  agent: string
  target: RuntimeClientTarget
  provider: ProviderRateLimits | null
  iconOnly?: boolean
  asSubmenu?: boolean
  triggerContent?: React.ReactNode
  chatAction?: ChatAccountAction
  onSwitched?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const displayMode = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
  const [sortMode, setSortMode] = useMagpieAccountSortMode()
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useMagpieAutoFailoverEnabled()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [open, setOpen] = useState(false)
  const [accounts, setAccounts] = useState<MagpieSubscriptionAccount[]>(() => {
    const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts')
    return cached ? filterMagpieAccountsForAgent(cached, agent) : []
  })
  const [loaded, setLoaded] = useState(
    () => getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts') !== null
  )
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)
  const knownAgentKeyRef = useRef<string | undefined>(accounts[0]?.agent)

  useEffect(() => {
    knownAgentKeyRef.current = accounts[0]?.agent
  }, [accounts])

  const refreshList = useCallback(
    (preferLiveAgentRefresh = false) => {
      const rpcTarget: RuntimeClientTarget = environmentId
        ? { kind: 'environment', environmentId }
        : { kind: 'local' }
      void loadAgentAccounts(rpcTarget, agent, {
        preferLiveAgentRefresh,
        knownAgentKey: knownAgentKeyRef.current
      })
        .then((next) => {
          if (mountedRef.current) {
            setAccounts(next)
            setLoaded(true)
          }
        })
        .catch((error: unknown) => {
          if (mountedRef.current) {
            setLoaded(true)
          }
          console.error(`Failed to load Magpie ${agent} accounts:`, error)
        })
    },
    [agent, environmentId]
  )

  useEffect(() => {
    mountedRef.current = true
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    const initialCached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
    if (initialCached) {
      setAccounts(filterMagpieAccountsForAgent(initialCached, agent))
      setLoaded(true)
    } else {
      setAccounts([])
      setLoaded(false)
    }
    const unsubscribe = subscribeMagpieCache(rpcTarget, 'accounts', () => {
      const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
      if (cached && mountedRef.current) {
        setAccounts(filterMagpieAccountsForAgent(cached, agent))
        setLoaded(true)
      }
    })
    if (chatAction) {
      refreshList(false)
    }
    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [agent, chatAction, environmentId, refreshList])

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen)
      if (nextOpen) {
        refreshList(true)
      }
    },
    [refreshList]
  )

  const handleSelectAccount = (switchAgent: string, switchTarget: string): void => {
    if (busy) {
      return
    }
    setBusy(true)
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void runSwitchAccountAction({
      target: rpcTarget,
      providerAgent: agent,
      switchAgent,
      switchTarget,
      chatAction,
      unavailableMessage: t(
        'components.native-chat.usageLimitActions.accountUnavailable',
        'This chat cannot move to another account. Hand it off to another agent instead.'
      ),
      switchedMessage: t('settings.magpie.accounts.switched', 'Account switched.'),
      onAccounts: (next) => {
        if (mountedRef.current) {
          setAccounts(next)
          setLoaded(true)
        }
      },
      onSwitched,
      onError: (message) => toast.error(message),
      onDone: () => {
        if (mountedRef.current) {
          setBusy(false)
        }
      }
    })
  }

  const handleRefreshSignIns = (): void => {
    if (busy) {
      return
    }
    setBusy(true)
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void runRefreshAccountsAction({
      target: rpcTarget,
      agent,
      refreshedMessage: t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.'),
      onAccounts: (next) => {
        if (mountedRef.current) {
          setAccounts(next)
          setLoaded(true)
        }
      },
      onSwitched,
      onError: (message) => toast.error(message),
      onDone: () => {
        if (mountedRef.current) {
          setBusy(false)
        }
      }
    })
  }

  const handleManageAccounts = (): void => {
    setOpen(false)
    openMagpieAccountsSettings(target)
  }

  const reconciledAccounts = useMemo(
    () => reconcileMagpieAccountsWithProvider(accounts, provider),
    [accounts, provider]
  )
  const now = useResetCountdownClock(collectMagpieResetTimestamps(reconciledAccounts))
  const sortedAccounts = useMemo(
    () => sortMagpieAccounts(reconciledAccounts, sortMode, now),
    [reconciledAccounts, sortMode, now]
  )

  const chatControl =
    chatAction && (agent === 'claude' || agent === 'antigravity')
      ? providerChatAccountControl(agent, chatAction, loaded, reconciledAccounts.length, busy)
      : undefined
  if (chatAction && (!chatControl || chatControl.add)) {
    return chatControl?.button ?? null
  }

  const activeAccount = reconciledAccounts.find((account) => account.active)
  const activeLabel = activeAccount ? parseMagpieAccountDisplay(activeAccount).label : undefined
  const ariaLabel =
    agent === 'claude'
      ? t(
          'auto.components.status.bar.StatusBar.3dd7ddfae1',
          'Open Claude details and account switcher'
        )
      : agent === 'codex'
        ? t(
            'auto.components.status.bar.StatusBar.ba55303942',
            'Open Codex details and account switcher'
          )
        : t('auto.components.status.bar.UsageRosterPanel.openDetails', 'Open usage details')

  return (
    <ProviderDetailsMenu
      provider={provider}
      iconOnly={iconOnly}
      asSubmenu={asSubmenu}
      triggerContent={triggerContent}
      trigger={chatControl?.button}
      ariaLabel={ariaLabel}
      variant="account"
      accountLabel={loaded ? activeLabel : undefined}
      open={open}
      onOpenChange={handleOpenChange}
    >
      {loaded && reconciledAccounts.length === 0 ? (
        <div className="space-y-1 p-1">
          <div className="px-2 py-1 text-xs text-muted-foreground">
            {t(
              'settings.magpie.switcher.emptyForAgent',
              'No Magpie subscription accounts yet for {{agent}}.',
              { agent }
            )}
          </div>
          <DropdownMenuItem onSelect={handleManageAccounts}>
            <UserPlus className="size-3.5" />
            {t('settings.magpie.switcher.addInMagpie', 'Add account in Magpie…')}
          </DropdownMenuItem>
        </div>
      ) : loaded ? (
        <>
          <AccountSwitchSection
            heading={t('settings.magpie.switcher.heading', 'Magpie accounts')}
            headerAction={
              reconciledAccounts.length > 1 ? (
                <MagpieAccountSortButton mode={sortMode} onChange={setSortMode} />
              ) : undefined
            }
            targets={sortedAccounts}
            panelShowsActiveAccount={!chatAction && Boolean(activeAccount)}
            onOpenSettings={handleManageAccounts}
          >
            {sortedAccounts.map((account) => {
              const display = parseMagpieAccountDisplay(account)
              const detail = !account.on
                ? display.detail
                  ? `${display.detail} · ${t('settings.magpie.accounts.off', 'off')}`
                  : t('settings.magpie.accounts.off', 'off')
                : display.detail
              const windowLines = formatMagpieAccountWindowLines(
                account.windows,
                displayMode,
                now,
                intlLocale,
                t
              )
              const tooltip = formatMagpieAccountTooltip(account, displayMode, now, intlLocale, t)
              return (
                <AccountSwitchRowItem
                  key={`${account.agent}:${account.user}`}
                  label={display.label}
                  detail={detail}
                  tooltip={tooltip}
                  usageClassName="w-auto max-w-56"
                  active={account.active}
                  disabled={busy || account.active || !account.on}
                  onSelect={(event) => {
                    event.preventDefault()
                    if (!account.active && account.on) {
                      handleSelectAccount(account.agent, display.target)
                    }
                  }}
                >
                  <MagpieAccountRowUsage lines={windowLines} />
                </AccountSwitchRowItem>
              )
            })}
          </AccountSwitchSection>
          {reconciledAccounts.length > 1 ? (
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
        </>
      ) : null}
    </ProviderDetailsMenu>
  )
}
