import { useState } from 'react'
import { LogIn, Plus, Trash2 } from 'lucide-react-native'
import { SwipeRowActions, type SwipeRowAction } from '../components/list/SwipeRowActions'
import { ConfirmModal } from '../components/sheets/ConfirmModal'
import {
  isApiProfile,
  isNativeCliAccountProvider,
  type ManagedDataAccountProvider as ManagedDataProvider,
  type NativeCliAccountProvider
} from '../../../src/shared/agent-accounts/managed-account-types'
import { ActivityIndicator, View } from 'react-native'
import type { AccountsSnapshot } from './accounts-snapshot'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export type { ManagedDataProvider }

export function managedDataBusyId(provider: ManagedDataProvider, accountId: string | null): string {
  return `data:${provider}:${accountId ?? 'default'}`
}

export function ManagedDataAccountSection({
  provider,
  snapshot,
  busyAccountId,
  switchBlocked,
  onSelect,
  onSignIn,
  onRemove
}: {
  provider: ManagedDataProvider
  snapshot: AccountsSnapshot
  busyAccountId: string | null
  switchBlocked: boolean
  onSelect: (provider: ManagedDataProvider, accountId: string | null) => void
  onSignIn?: (provider: NativeCliAccountProvider, accountId?: string) => void
  onRemove?: (provider: ManagedDataProvider, accountId: string) => void
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const state = snapshot[provider]
  const [removing, setRemoving] = useState<string>()
  const account = state?.accounts.find((item) => item.id === removing)
  const login =
    isNativeCliAccountProvider(provider) && onSignIn
      ? (id?: string) => onSignIn(provider, id)
      : undefined
  if (!state || (!login && !state.accounts.length)) {
    return null
  }
  const remove = t('accounts.nativeCli.remove', 'Remove')
  const renew = t('accounts.nativeCli.renew', 'Sign in again')
  const agent = provider === 'gemini' ? 'Gemini CLI' : TUI_AGENT_DISPLAY_NAMES[provider]
  type Row = (typeof state.accounts)[number]
  const renderAccount = (row: Row) => {
    const selected = row.id === state.activeAccountId
    const api = isApiProfile(row)
    const signIn = !api && login ? () => login(row.id) : undefined
    const swipe: SwipeRowAction[] = []
    if (signIn && !row.needsSignIn) {
      swipe.push({
        label: renew,
        accessibilityLabel: `${renew} · ${row.label}`,
        icon: LogIn,
        background: colors.accentBlue,
        foreground: colors.onAccent,
        onPress: signIn
      })
    }
    if (onRemove) {
      swipe.push({
        label: remove,
        accessibilityLabel: `${remove} · ${row.label}`,
        icon: Trash2,
        background: colors.statusRed,
        foreground: colors.onStatusRed,
        onPress: () => setRemoving(row.id)
      })
    }
    const press = row.needsSignIn ? signIn : selected ? undefined : () => onSelect(provider, row.id)
    const subtitle = row.needsSignIn
      ? signIn
        ? renew
        : t('accounts.nativeCli.host', 'Sign in on the host')
      : row.integrations.join(', ')
    return (
      <SwipeRowActions key={row.id} trailing={swipe} enabled={!switchBlocked}>
        {(guard) => (
          <ListRow
            title={row.label}
            subtitle={subtitle}
            selected={selected}
            accessory={
              busyAccountId === managedDataBusyId(provider, row.id) ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : undefined
            }
            onPress={switchBlocked || !press ? undefined : guard(press)}
          />
        )}
      </SwipeRowActions>
    )
  }
  const apiAccounts = state.accounts.filter(isApiProfile)
  return (
    <View>
      <SectionHeader title={agent} icon={<MobileAgentIcon agentId={provider} size={14} />} />
      <ListGroup>
        <ListRow
          key="default"
          title={t('accounts.screen.default', 'System default')}
          subtitle={t('accounts.screen.agentLogin', "Use the agent's own login")}
          selected={state.activeAccountId === null}
          onPress={
            switchBlocked || !state.activeAccountId ? undefined : () => onSelect(provider, null)
          }
        />
        {state.accounts.filter((row) => !isApiProfile(row)).map(renderAccount)}
        {login && (
          <ListRow
            key="add"
            title={t('accounts.nativeCli.add', 'Add account')}
            leading={<Plus size={16} color={colors.textSecondary} />}
            onPress={switchBlocked ? undefined : () => login()}
          />
        )}
      </ListGroup>
      {apiAccounts.length > 0 && (
        <>
          <SectionHeader
            title={t('accounts.nativeCli.apiSection', '{{agent}} API configurations', { agent })}
          />
          <ListGroup>{apiAccounts.map(renderAccount)}</ListGroup>
        </>
      )}
      {account && onRemove && (
        <ConfirmModal
          visible
          destructive
          title={t('accounts.nativeCli.removeTitle', 'Remove {{account}}?', {
            account: account.label
          })}
          message={t(
            'accounts.nativeCli.removeBody',
            'This deletes credentials and conversation data stored in this profile on the host.'
          )}
          confirmLabel={remove}
          onCancel={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined)
            if (!switchBlocked) {
              onRemove(provider, account.id)
            }
          }}
        />
      )}
    </View>
  )
}
