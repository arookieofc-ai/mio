import { useState } from 'react'
import { PHONE_NATIVE_ACCOUNTS_RUNTIME_CAPABILITY } from '../../../src/shared/remote-runtime/protocol/account-runtime-capabilities'
import { useRuntimeCapability } from '../transport/connection/use-runtime-capability'
import { MobileNativeCliSignInSheet } from './sign-in/MobileNativeCliSignInSheet'
import {
  managedDataAccountProviders,
  type NativeCliAccountProvider
} from '../../../src/shared/agent-accounts/managed-account-types'
import { View } from 'react-native'
import type { AccountsSnapshot } from './accounts-snapshot'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { getProviderDisplayName } from '../../../src/shared/agent-usage/display/usage-provider-windows'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { ProviderUsageWindows } from './ProviderUsageWindows'
import { UsageStatusNote } from './usage/UsageStatusNote'
import { getAntigravityUsage, getOtherUsageProviders } from './usage/usage-selectors'
import {
  ManagedDataAccountSection,
  managedDataBusyId,
  type ManagedDataProvider
} from './managed-data-account-section'
import {
  AntigravityAccountSection,
  antigravityBusyId,
  useProviderAccountSwitch
} from './antigravity-account-section'
import { selectDataAccount, removeDataAccount } from './provider-account-operations'
import {
  antigravitySwitchedMessage,
  antigravitySwitchFailedTitle,
  requestAntigravitySelect
} from './antigravity-account-switch'

/** The sections after Claude and Codex: CLI profiles, saved Antigravity accounts, and every other provider's usage. */
export function ProviderAccountSections({
  hostName,
  client,
  live,
  snapshot,
  now,
  reloadKey,
  busyAccountId,
  switchBlocked,
  onBusyAccountId,
  onSwitched,
  onNotice,
  onToast
}: {
  hostName: string
  client: RpcClient | null
  live: boolean
  snapshot: AccountsSnapshot | null
  now: number
  reloadKey: number
  busyAccountId: string | null
  switchBlocked: boolean
  onBusyAccountId: (id: string | null) => void
  onSwitched: () => Promise<void>
  onNotice: (notice: { title: string; message: string }) => void
  onToast: (message: string) => void
}) {
  const t = useMobileTranslation()
  const canManage = useRuntimeCapability(client, live, PHONE_NATIVE_ACCOUNTS_RUNTIME_CAPABILITY)
  const [login, setLogin] = useState<{
    provider: NativeCliAccountProvider
    accountId?: string
    client: RpcClient
  }>()
  const accountSwitch = useProviderAccountSwitch(client, live, reloadKey)
  if (!snapshot) {
    return null
  }

  const runSwitch = async (
    busyId: string,
    run: (client: RpcClient) => Promise<void>,
    failedTitle = t('accounts.screen.switchFailed', 'Could not switch account')
  ) => {
    if (!client) {
      return
    }
    onBusyAccountId(busyId)
    try {
      await run(client)
      await onSwitched()
    } catch (e) {
      onNotice({
        title: failedTitle,
        message: e instanceof Error ? e.message : String(e)
      })
    } finally {
      onBusyAccountId(null)
    }
  }
  const selectManagedData = (provider: ManagedDataProvider, accountId: string | null) =>
    void runSwitch(managedDataBusyId(provider, accountId), async (rpc) => {
      selectDataAccount.interpret(await selectDataAccount.request(rpc, { provider, accountId }))
    })
  const selectAntigravity = (accountId: string) =>
    void runSwitch(
      antigravityBusyId(accountId),
      async (rpc) => {
        const next = await requestAntigravitySelect(rpc, accountId)
        accountSwitch.replaceAntigravity(next)
        onToast(antigravitySwitchedMessage(t, next, accountId))
      },
      antigravitySwitchFailedTitle(t)
    )

  const others = getOtherUsageProviders(snapshot)
  return (
    <>
      {accountSwitch.supported
        ? managedDataAccountProviders.map((provider) => (
            <ManagedDataAccountSection
              key={provider}
              provider={provider}
              snapshot={snapshot}
              busyAccountId={busyAccountId}
              switchBlocked={switchBlocked}
              onSelect={selectManagedData}
              onSignIn={
                canManage && client
                  ? (provider, accountId) => setLogin({ provider, accountId, client })
                  : undefined
              }
              onRemove={
                canManage
                  ? (provider, accountId) =>
                      void runSwitch(
                        managedDataBusyId(provider, accountId),
                        async (rpc) => {
                          removeDataAccount.interpret(
                            await removeDataAccount.request(rpc, { provider, accountId })
                          )
                        },
                        t('accounts.nativeCli.removeError', 'Could not remove account')
                      )
                  : undefined
              }
            />
          ))
        : null}
      {login && login.client === client && (
        <MobileNativeCliSignInSheet
          client={login.client}
          provider={login.provider}
          accountId={login.accountId}
          hostName={hostName}
          onCancel={() => setLogin(undefined)}
          onSaved={(label) => {
            setLogin(undefined)
            onToast(t('accounts.nativeCli.saved', 'Signed in as {{account}}', { account: label }))
            void onSwitched()
          }}
        />
      )}
      <AntigravityAccountSection
        state={accountSwitch.antigravity}
        usage={getAntigravityUsage(snapshot)}
        now={now}
        busyAccountId={busyAccountId}
        switchBlocked={switchBlocked}
        onSelect={selectAntigravity}
      />
      {/* Usage only; these accounts are managed on desktop. */}
      {others.length > 0 ? (
        <View>
          <SectionHeader title={t('accounts.screen.otherAgents', 'Other agents')} />
          <ListGroup>
            {others.map((limits) => (
              <ListRow
                key={limits.provider}
                title={getProviderDisplayName(limits.provider)}
                leading={<MobileAgentIcon agentId={limits.provider} size={16} />}
                detail={
                  <>
                    <ProviderUsageWindows limits={limits} now={now} />
                    <UsageStatusNote limits={limits} />
                  </>
                }
              />
            ))}
          </ListGroup>
        </View>
      ) : null}
    </>
  )
}
