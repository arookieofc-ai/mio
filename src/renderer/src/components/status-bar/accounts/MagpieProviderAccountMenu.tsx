import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { RefreshCw, UserPlus } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue,
  subscribeMagpieCache
} from '@/runtime/magpie/magpie-query-cache'
import { useAppStore } from '@/store/index'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { ProviderDetailsMenu } from '../usage/ProviderDetailsMenu'
import { AccountSwitchSection } from './AccountSwitchList'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import { providerChatAccountControl, type ChatAccountAction } from './ProviderAccountChatButton'
import {
  filterMagpieAccountsForAgent,
  formatMagpieWindowSummary,
  openMagpieAccountsSettings,
  parseMagpieAccountDisplay
} from './magpie-account-menu-format'

async function loadAgentAccounts(
  target: RuntimeClientTarget,
  agent: string
): Promise<MagpieSubscriptionAccount[]> {
  const accounts = await loadMagpieCached({
    target,
    sliceKey: 'accounts',
    loader: async () =>
      (await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.accounts', {})).accounts
  })
  return filterMagpieAccountsForAgent(accounts, agent)
}

async function runSwitchAccountAction(args: {
  target: RuntimeClientTarget
  providerAgent: string
  switchAgent: string
  switchTarget: string
  chatAction?: ChatAccountAction
  unavailableMessage: string
  switchedMessage: string
  onAccounts: (accounts: MagpieSubscriptionAccount[]) => void
  onSwitched?: () => void
  onError: (message: string) => void
  onDone: () => void
}): Promise<void> {
  try {
    if (args.chatAction && !(await args.chatAction.canSwitch())) {
      toast.error(args.unavailableMessage)
      return
    }
    const response = await callRuntimeRpc<MagpieAccountsResponse>(
      args.target,
      'magpie.switchAccount',
      {
        agent: args.switchAgent,
        target: args.switchTarget
      }
    )
    setMagpieCachedValue(args.target, 'accounts', response.accounts)
    args.onAccounts(filterMagpieAccountsForAgent(response.accounts, args.providerAgent))
    toast.success(args.switchedMessage)
    args.onSwitched?.()
  } catch (cause) {
    args.onError(cause instanceof Error ? cause.message : String(cause))
  } finally {
    args.onDone()
  }
}

async function runRefreshAccountsAction(args: {
  target: RuntimeClientTarget
  agent: string
  refreshedMessage: string
  onAccounts: (accounts: MagpieSubscriptionAccount[]) => void
  onSwitched?: () => void
  onError: (message: string) => void
  onDone: () => void
}): Promise<void> {
  try {
    const response = await callRuntimeRpc<MagpieAccountsResponse>(
      args.target,
      'magpie.refreshAccounts',
      {}
    )
    setMagpieCachedValue(args.target, 'accounts', response.accounts)
    args.onAccounts(filterMagpieAccountsForAgent(response.accounts, args.agent))
    toast.success(args.refreshedMessage)
    args.onSwitched?.()
  } catch (cause) {
    args.onError(cause instanceof Error ? cause.message : String(cause))
  } finally {
    args.onDone()
  }
}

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
  const displayMode = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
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

  const refreshList = useCallback(() => {
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void loadAgentAccounts(rpcTarget, agent)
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
  }, [agent, environmentId])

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
      refreshList()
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
        refreshList()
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

  const chatControl =
    chatAction && (agent === 'claude' || agent === 'antigravity')
      ? providerChatAccountControl(agent, chatAction, loaded, accounts.length, busy)
      : undefined
  if (chatAction && (!chatControl || chatControl.add)) {
    return chatControl?.button ?? null
  }

  const activeAccount = accounts.find((account) => account.active)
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
      {loaded && accounts.length === 0 ? (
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
            targets={accounts}
            panelShowsActiveAccount={!chatAction && Boolean(activeAccount)}
            onOpenSettings={handleManageAccounts}
          >
            {accounts.map((account) => {
              const display = parseMagpieAccountDisplay(account)
              const detail = !account.on
                ? display.detail
                  ? `${display.detail} · ${t('settings.magpie.accounts.off', 'off')}`
                  : t('settings.magpie.accounts.off', 'off')
                : display.detail
              const windowSummary = formatMagpieWindowSummary(account.windows, displayMode)
              return (
                <AccountSwitchRowItem
                  key={`${account.agent}:${account.user}`}
                  label={display.label}
                  detail={detail}
                  active={account.active}
                  disabled={busy || account.active || !account.on}
                  onSelect={(event) => {
                    event.preventDefault()
                    if (!account.active && account.on) {
                      handleSelectAccount(account.agent, display.target)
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
          </AccountSwitchSection>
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
