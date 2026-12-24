import { useTransition } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { useHostSetting } from '../host-scope/use-host-setting'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import { getAutomaticSwitchSearchEntries } from './accounts-search'

export function AutomaticAccountSwitchingSetting({
  model
}: {
  model: AccountsPaneSectionModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const [saving, startTransition] = useTransition()
  const { setting, update } = useHostSetting({
    owner: model.accountOwner,
    settingKey: 'automaticAccountSwitching',
    localSettings: model.settings,
    updateLocalSettings: model.updateSettingsOrThrow,
    updateFailedMessage: t(
      'accounts.automaticSwitch.saveFailed',
      'Could not save automatic account switching'
    )
  })
  if (setting.state !== 'ready') {
    return null
  }
  const [{ title, description }] = getAutomaticSwitchSearchEntries()
  const orderHint = t(
    'accounts.directory.order',
    'If you save two or more Claude accounts or two or more Codex accounts, drag them within that service to set their priority.'
  )
  return (
    <SearchableSetting title={title} forceVisible>
      <SettingsSwitchRow
        label={title}
        description={`${description} ${orderHint}`}
        checked={setting.value}
        disabled={saving || model.accountRuntimeUnavailable}
        onChange={() => startTransition(() => update(!setting.value))}
      />
    </SearchableSetting>
  )
}
