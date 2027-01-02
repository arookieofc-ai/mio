import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import {
  getWorkerAutoReleaseDescription,
  getWorkerAutoReleaseTitle
} from './worker-auto-release-copy'
import { useTranslate } from '../../../i18n/use-translate'

export function OrchestrationWorkerAutoReleaseSetting({
  settings,
  updateSettings
}: SettingsBinding<void | Promise<void>>): React.JSX.Element {
  const t = useTranslate()
  const enabled = settings.orchestrationWorkerAutoReleaseEnabled !== false
  return (
    <SettingsSwitchRow
      label={getWorkerAutoReleaseTitle(t)}
      description={getWorkerAutoReleaseDescription(t)}
      checked={enabled}
      ariaLabel={getWorkerAutoReleaseTitle(t)}
      onChange={() => {
        void updateSettings({ orchestrationWorkerAutoReleaseEnabled: !enabled })
      }}
    />
  )
}
