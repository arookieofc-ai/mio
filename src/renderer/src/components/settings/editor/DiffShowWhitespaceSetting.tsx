import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { useTranslate } from '@/i18n/use-translate'
import { EditorOnOffSetting } from './EditorSegmentedSetting'

export function DiffShowWhitespaceSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const t = useTranslate()
  return (
    <EditorOnOffSetting
      id={GENERAL_SETTING_ANCHORS.diffWhitespace}
      title={t(
        'auto.components.settings.GeneralEditorSettingsSection.0971ef5c63',
        'Diff show whitespace'
      )}
      description={t(
        'auto.components.settings.GeneralEditorSettingsSection.94a479cef3',
        'Show leading and trailing whitespace differences in diffs.'
      )}
      keywords={['diff', 'whitespace', 'spaces', 'tabs', 'trim', 'indentation']}
      enabled={Boolean(settings.diffShowWhitespace)}
      onChange={(enabled) => updateSettings({ diffShowWhitespace: enabled })}
    />
  )
}
