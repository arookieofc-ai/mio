import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorUsageHintsEntry(t: Translate = translate) {
  return {
    title: t('ideUsageHints.title', 'Inline usages'),
    description: t(
      'ideUsageHints.description',
      'Show indexed usage counts beside visible declarations. Select one to search the workspace.'
    ),
    keywords: translateSearchKeyword(
      'ideUsageHints.keywords',
      'code vision lens usages reference counts navigation',
      undefined,
      t
    )
  }
}

export function EditorUsageHintsSetting({ settings, updateSettings }: SettingsBinding) {
  const entry = getEditorUsageHintsEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorUsageHints}
      {...entry}
      checked={settings.editorUsageHints === true}
      onChange={() => updateSettings({ editorUsageHints: settings.editorUsageHints !== true })}
    />
  )
}
