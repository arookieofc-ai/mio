import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  getMagpieCachedValue,
  isMagpieCacheFresh,
  loadMagpieCached,
  MAGPIE_CACHE_LIVE_TTL_MS,
  setMagpieCachedValue
} from '@/runtime/magpie/magpie-query-cache'
import type {
  MagpieAccountsResponse,
  MagpieSubscriptionAccount
} from '../../../../../shared/magpie/magpie-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ChatAccountAction } from './ProviderAccountChatButton'
import { filterMagpieAccountsForAgent } from './magpie-account-menu-format'
import { mergeMagpieAgentAccounts } from './magpie-account-usage-sync'

export async function loadAgentAccounts(
  target: RuntimeClientTarget,
  agent: string,
  options?: { preferLiveAgentRefresh?: boolean; knownAgentKey?: string }
): Promise<MagpieSubscriptionAccount[]> {
  const cachedAll = getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts')
  if (
    options?.preferLiveAgentRefresh &&
    cachedAll !== null &&
    !isMagpieCacheFresh(target, 'accounts', MAGPIE_CACHE_LIVE_TTL_MS)
  ) {
    const queryAgent = options.knownAgentKey ?? agent
    const response = await callRuntimeRpc<MagpieAccountsResponse>(
      target,
      'magpie.accounts',
      { agent: queryAgent },
      { background: true }
    )
    const latestAll =
      getMagpieCachedValue<MagpieSubscriptionAccount[]>(target, 'accounts') ?? cachedAll
    const merged = mergeMagpieAgentAccounts(latestAll, agent, response.accounts)
    setMagpieCachedValue(target, 'accounts', merged)
    return filterMagpieAccountsForAgent(merged, agent)
  }
  const accounts = await loadMagpieCached({
    target,
    sliceKey: 'accounts',
    loader: async () =>
      (await callRuntimeRpc<MagpieAccountsResponse>(target, 'magpie.accounts', {})).accounts
  })
  return filterMagpieAccountsForAgent(accounts, agent)
}

export async function runSwitchAccountAction(args: {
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

export async function runMagpieAccountsMutation(args: {
  target: RuntimeClientTarget
  method: 'magpie.switchAccount' | 'magpie.refreshAccounts'
  params: Record<string, unknown>
  successMessage: string
  onAccounts: (accounts: MagpieSubscriptionAccount[]) => void
  onSwitched?: () => void
  onError: (message: string) => void
  onDone: () => void
}): Promise<void> {
  try {
    const response = await callRuntimeRpc<MagpieAccountsResponse>(
      args.target,
      args.method,
      args.params
    )
    setMagpieCachedValue(args.target, 'accounts', response.accounts)
    args.onAccounts(response.accounts)
    toast.success(args.successMessage)
    args.onSwitched?.()
  } catch (cause) {
    args.onError(cause instanceof Error ? cause.message : String(cause))
  } finally {
    args.onDone()
  }
}

export async function runRefreshAccountsAction(args: {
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
