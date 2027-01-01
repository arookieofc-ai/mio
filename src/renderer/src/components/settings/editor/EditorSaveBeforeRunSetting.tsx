import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorSaveBeforeRunEntry(t: Translate = translate) {
  return {
    title: t('saveBeforeRun.title', 'Save before running'),
    description: t(
      'saveBeforeRun.description',
      'Save edited files in this workspace before starting a run, test, or debug launch.'
    ),
    keywords: translateSearchKeyword(
      'saveBeforeRun.keywords',
      'save run test debug build F5',
      undefined,
      t
    )
  }
}

export function EditorSaveBeforeRunSetting({ settings, updateSettings }: SettingsBinding) {
  const entry = getEditorSaveBeforeRunEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorSaveBeforeRun}
      {...entry}
      checked={settings.editorSaveBeforeRun === true}
      onChange={() =>
        updateSettings({ editorSaveBeforeRun: settings.editorSaveBeforeRun !== true })
      }
    />
  )
}
