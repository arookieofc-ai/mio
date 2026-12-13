import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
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
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStatusBarMenuFocusHandoff } from '../usage/ProviderDetailsMenu'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import { providerChatAccountControl, type ChatAccountAction } from './ProviderAccountChatButton'
import {
  filterMagpieAccountsForAgent,
  formatMagpieWindowSummary,
  openMagpieAccountsSettings,
  parseMagpieAccountDisplay
} from './magpie-account-menu-format'

async function loadAntigravityMagpieAccounts(
  target: RuntimeClientTarget
): Promise<MagpieSubscriptionAccount[]> {
  const accounts = await loadMagpieCached({
    target,
    sliceKey: 'accounts',
    loader: async () =>
      (await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.accounts', {})).accounts
  })
  return filterMagpieAccountsForAgent(accounts, 'antigravity')
}

async function switchAntigravityMagpieAccount(args: {
  target: RuntimeClientTarget
  switchAgent: string
  switchTarget: string
  chatAction: ChatAccountAction
  unavailableMessage: string
  switchedMessage: string
  onAccounts: (accounts: MagpieSubscriptionAccount[]) => void
  onError: (message: string) => void
  onDone: () => void
}): Promise<void> {
  try {
    if (!(await args.chatAction.canSwitch())) {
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
    args.onAccounts(filterMagpieAccountsForAgent(response.accounts, 'antigravity'))
    toast.success(args.switchedMessage)
  } catch (cause) {
    args.onError(cause instanceof Error ? cause.message : String(cause))
  } finally {
    args.onDone()
  }
}

export function MagpieChatAccountMenu({
  target,
  chatAction
}: {
  target: RuntimeClientTarget
  chatAction: ChatAccountAction
}): React.JSX.Element | null {
  const t = useTranslate()
  const displayMode = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
  const [accounts, setAccounts] = useState<MagpieSubscriptionAccount[]>(() => {
    const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts')
    return cached ? filterMagpieAccountsForAgent(cached, 'antigravity') : []
  })
  const [loaded, setLoaded] = useState(
    () => getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts') !== null
  )
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)
  const focusHandoff = useStatusBarMenuFocusHandoff()

  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const load = useCallback(() => {
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void loadAntigravityMagpieAccounts(rpcTarget)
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
        console.error('Failed to load Magpie Antigravity accounts for chat:', error)
      })
  }, [environmentId])

  useEffect(() => {
    mountedRef.current = true
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    const unsubscribe = subscribeMagpieCache(rpcTarget, 'accounts', () => {
      const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(rpcTarget, 'accounts')
      if (cached && mountedRef.current) {
        setAccounts(filterMagpieAccountsForAgent(cached, 'antigravity'))
        setLoaded(true)
      }
    })
    load()
    return () => {
      mountedRef.current = false
      unsubscribe()
    }
  }, [environmentId, load])

  const control = providerChatAccountControl(
    'antigravity',
    chatAction,
    loaded,
    accounts.length,
    busy
  )
  if (!control || control.add) {
    return control?.button ?? null
  }

  const select = (switchAgent: string, switchTarget: string): void => {
    if (busy) {
      return
    }
    setBusy(true)
    const rpcTarget: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    void switchAntigravityMagpieAccount({
      target: rpcTarget,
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
      onError: (message) => toast.error(message),
      onDone: () => {
        if (mountedRef.current) {
          setBusy(false)
        }
      }
    })
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          focusHandoff.reset()
          load()
        }
      }}
      modal={false}
    >
      <DropdownMenuTrigger asChild>{control.button}</DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-72 max-w-[calc(100vw-1rem)]"
        onPointerDownOutside={focusHandoff.onPointerDownOutside}
        onCloseAutoFocus={focusHandoff.onCloseAutoFocus}
      >
        <DropdownMenuLabel>
          {t('settings.magpie.switcher.heading', 'Magpie accounts')}
        </DropdownMenuLabel>
        <div className="max-h-[min(300px,40vh)] overflow-y-auto pb-1 scrollbar-sleek">
          {accounts.map((account) => {
            const display = parseMagpieAccountDisplay(account)
            const windowSummary = formatMagpieWindowSummary(account.windows, displayMode)
            return (
              <AccountSwitchRowItem
                key={`${account.agent}:${account.user}`}
                label={display.label}
                detail={display.detail}
                active={account.active}
                disabled={busy || account.active || !account.on}
                onSelect={(event) => {
                  event.preventDefault()
                  if (!account.active && account.on) {
                    select(account.agent, display.target)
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
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            setOpen(false)
            openMagpieAccountsSettings(target)
          }}
        >
          {t('settings.magpie.switcher.manageInMagpie', 'Manage in Magpie Gateway…')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
