import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  loadMagpieCached,
  setMagpieCachedValue,
  subscribeMagpieCache
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

function toErrorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function buildTarget(environmentId: string | null): RuntimeClientTarget {
  return environmentId ? { kind: 'environment', environmentId } : { kind: 'local' }
}

async function runAccountAction(
  target: RuntimeClientTarget,
  action:
    | { kind: 'switch'; agent: string; target: string }
    | { kind: 'refresh' }
    | { kind: 'forget'; agent: string; target: string },
  busyKey: string,
  onAccounts: (accounts: MagpieSubscriptionAccount[]) => void,
  onBusyChange: (key: string | null) => void,
  messages: { switched: string; refreshed: string; forgotten: string }
): Promise<void> {
  onBusyChange(busyKey)
  try {
    const response =
      action.kind === 'switch'
        ? await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.switchAccount', {
            agent: action.agent,
            target: action.target
          })
        : action.kind === 'forget'
          ? await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.forgetAccount', {
              agent: action.agent,
              target: action.target
            })
          : await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.refreshAccounts', {})
    onAccounts(response.accounts)
    const toastMessage =
      action.kind === 'switch'
        ? messages.switched
        : action.kind === 'forget'
          ? messages.forgotten
          : messages.refreshed
    toast.success(toastMessage)
  } catch (cause) {
    toast.error(toErrorMessage(cause))
  } finally {
    onBusyChange(null)
  }
}

export function useMagpieAccountsData(target: RuntimeClientTarget, refreshNonce: number) {
  const t = useTranslate()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const [accounts, setAccountsState] = useState<MagpieSubscriptionAccount[] | null>(() =>
    getMagpieCachedValue<MagpieSubscriptionAccount[]>(buildTarget(environmentId), 'accounts')
  )
  const [accountsLoading, setAccountsLoading] = useState(false)
  const [accountsError, setAccountsError] = useState<string | null>(null)
  const [accountActionBusy, setAccountActionBusy] = useState<string | null>(null)

  const setAccounts = useCallback(
    (next: MagpieSubscriptionAccount[]) => {
      setMagpieCachedValue(buildTarget(environmentId), 'accounts', next)
      setAccountsState(next)
    },
    [environmentId]
  )

  useEffect(() => {
    const requestTarget = buildTarget(environmentId)
    return subscribeMagpieCache(requestTarget, 'accounts', () => {
      const next = getMagpieCachedValue<MagpieSubscriptionAccount[]>(requestTarget, 'accounts')
      if (next) {
        setAccountsState(next)
      }
    })
  }, [environmentId])

  useEffect(() => {
    let cancelled = false
    const requestTarget = buildTarget(environmentId)
    const cached = getMagpieCachedValue<MagpieSubscriptionAccount[]>(requestTarget, 'accounts')
    if (cached) {
      setAccountsState(cached)
    }
    const force = refreshNonce > 0
    setAccountsLoading(force || cached === null)
    setAccountsError(null)
    void loadMagpieCached({
      target: requestTarget,
      sliceKey: 'accounts',
      force,
      loader: async () =>
        (await callRuntimeRpc<MagpieAccountsResponse>(requestTarget, 'magpie.accounts', {}))
          .accounts
    })
      .then((nextAccounts) => {
        if (!cancelled) {
          setAccountsState(nextAccounts)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setAccountsError(toErrorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAccountsLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [environmentId, refreshNonce])

  const switchAccount = useCallback(
    (agent: string, switchTarget: string) =>
      runAccountAction(
        buildTarget(environmentId),
        { kind: 'switch', agent, target: switchTarget },
        `switch:${agent}:${switchTarget}`,
        setAccounts,
        setAccountActionBusy,
        {
          switched: t('settings.magpie.accounts.switched', 'Account switched.'),
          refreshed: t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.'),
          forgotten: t('settings.magpie.accounts.forgotten', 'Account removed.')
        }
      ),
    [environmentId, setAccounts, t]
  )

  const forgetAccount = useCallback(
    (agent: string, targetAccount: string) =>
      runAccountAction(
        buildTarget(environmentId),
        { kind: 'forget', agent, target: targetAccount },
        `forget:${agent}:${targetAccount}`,
        setAccounts,
        setAccountActionBusy,
        {
          switched: t('settings.magpie.accounts.switched', 'Account switched.'),
          refreshed: t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.'),
          forgotten: t('settings.magpie.accounts.forgotten', 'Account removed.')
        }
      ),
    [environmentId, setAccounts, t]
  )

  const refreshAccounts = useCallback(
    () =>
      runAccountAction(
        buildTarget(environmentId),
        { kind: 'refresh' },
        'refresh',
        setAccounts,
        setAccountActionBusy,
        {
          switched: t('settings.magpie.accounts.switched', 'Account switched.'),
          refreshed: t('settings.magpie.accounts.refreshed', 'Sign-ins refreshed.'),
          forgotten: t('settings.magpie.accounts.forgotten', 'Account removed.')
        }
      ),
    [environmentId, setAccounts, t]
  )

  return {
    accounts,
    setAccounts,
    accountsLoading,
    accountsError,
    accountActionBusy,
    switchAccount,
    forgetAccount,
    refreshAccounts
  }
}
