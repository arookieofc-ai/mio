import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'

export function getAutoSaveSearchEntry() {
  return {
    title: translate('settings.general.autoSave.title', 'Auto save'),
    description: translate(
      'settings.general.autoSave.description',
      'Save edits after a short pause.'
    ),
    keywords: [
      ...translateSearchKeyword('settings.general.search.keywords.auto_save', 'auto save'),
      ...translateSearchKeyword('auto.components.settings.general.search.86f54575c7', 'autosave'),
      ...translateSearchKeyword('auto.components.settings.general.search.4469b6fa4e', 'save'),
      translate(
        'auto.components.settings.GeneralEditorSettingsSection.a37865966c',
        'Auto save files'
      )
    ]
  }
}

export function GeneralAutoSaveSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const entry = getAutoSaveSearchEntry()
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.autoSave}
      {...entry}
      checked={settings.editorAutoSave}
      onChange={() => updateSettings({ editorAutoSave: !settings.editorAutoSave })}
    />
  )
}
