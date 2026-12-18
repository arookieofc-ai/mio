import { useOptimistic, useTransition } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  applyProviderAccountViewOrder,
  normalizeProviderAccountOrder,
  type OrderedAccountProvider
} from '../../../../../shared/agent-accounts/provider-account-order'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { readHostOwnedSetting } from '../../../../../shared/settings/host-owned-settings'
import { useServerSettingValue, type HostSettingsReply } from '../host-scope/use-host-setting'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { SortableAccountRows } from './sortable-account-rows'

const readOrder = (settings: HostSettingsReply) =>
  readHostOwnedSetting(settings, 'providerAccountOrder')

export function ProviderAccountOrderList<
  T extends { id: string; email: string; displayName?: string | null }
>({
  provider,
  model,
  roster,
  visible,
  disabled,
  renderAccount
}: {
  provider: OrderedAccountProvider
  model: AccountsPaneSectionModel
  roster: T[]
  visible: T[]
  disabled: boolean
  renderAccount: (account: T) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const { accountOwner, settings, updateSettingsOrThrow } = model
  const environmentId = accountOwner.kind === 'environment' ? accountOwner.environmentId : null
  const updateFailedMessage = t('accounts.order.saveFailed', 'Could not save account order')
  const remote = useServerSettingValue({ environmentId, read: readOrder, updateFailedMessage })
  const savedIds = environmentId ? undefined : settings.providerAccountOrder?.[provider]
  const [saving, startTransition] = useTransition()
  const [visibleIds, showOrder] = useOptimistic(savedIds, (_previous, next: string[]) => next)
  const canReorder =
    !model.accountRuntimeUnavailable &&
    model.accountOrderScopeKey !== undefined &&
    model.accountOrderRosterOwner?.[provider] === model.accountOrderScopeKey &&
    (!environmentId || remote.setting.state === 'ready')
  const applyOrder = (ids: string[]): void => {
    const orderedRoster = normalizeProviderAccountOrder(roster, savedIds)
    const nextOrder = applyProviderAccountViewOrder(orderedRoster, ids)
    startTransition(async () => {
      showOrder(nextOrder)
      const update = { providerAccountOrder: { [provider]: nextOrder } }
      if (environmentId) {
        await remote.update(update, undefined, model.reloadAccountRoster)
        return
      }
      try {
        await updateSettingsOrThrow(update)
      } catch (error) {
        toast.error(updateFailedMessage, { description: errorMessage(error) })
        model.reloadAccountRoster?.()
      }
    })
  }
  return (
    <SortableAccountRows
      accounts={normalizeProviderAccountOrder(visible, visibleIds)}
      renderAccount={renderAccount}
      disabled={disabled || saving}
      onMove={canReorder ? applyOrder : undefined}
    />
  )
}
