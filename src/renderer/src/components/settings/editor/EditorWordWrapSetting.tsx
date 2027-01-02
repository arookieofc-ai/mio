import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { useTranslate } from '@/i18n/use-translate'
import { EditorOnOffSetting } from './EditorSegmentedSetting'

export function EditorWordWrapSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const t = useTranslate()
  return (
    <EditorOnOffSetting
      id={GENERAL_SETTING_ANCHORS.editorWrap}
      title={t(
        'auto.components.settings.GeneralEditorSettingsSection.75e326278e',
        'Editor word wrap'
      )}
      description={t(
        'auto.components.settings.GeneralEditorSettingsSection.9b18de6eea',
        'Wrap long lines in file editors instead of requiring horizontal scrolling.'
      )}
      keywords={['editor', 'code', 'word wrap', 'wrap', 'horizontal scroll', 'long lines']}
      enabled={settings.editorWordWrap !== false}
      onChange={(enabled) => updateSettings({ editorWordWrap: enabled })}
    />
  )
}
