import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import {
  getCoordinatorApprovalsDescription,
  getCoordinatorApprovalsTitle
} from './coordinator-approvals-copy'
import { useTranslate } from '../../../i18n/use-translate'

export function OrchestrationCoordinatorApprovalsSetting({
  settings,
  updateSettings
}: SettingsBinding<void | Promise<void>>): React.JSX.Element {
  const t = useTranslate()
  const enabled = settings.orchestrationCoordinatorApprovalsEnabled === true
  return (
    <SettingsSwitchRow
      label={getCoordinatorApprovalsTitle(t)}
      description={getCoordinatorApprovalsDescription(t)}
      checked={enabled}
      ariaLabel={getCoordinatorApprovalsTitle(t)}
      onChange={() => {
        void updateSettings({ orchestrationCoordinatorApprovalsEnabled: !enabled })
      }}
    />
  )
}
