import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorInlayHintsEntry(t: Translate = translate) {
  return {
    title: t('ideHints.title', 'Inlay hints'),
    description: t(
      'ideHints.description',
      'Show inferred types and parameter names from the language server beside your code.'
    ),
    keywords: translateSearchKeyword(
      'ideHints.keywords',
      'inlay hints types parameters language server',
      undefined,
      t
    )
  }
}

export function EditorInlayHintsSetting({ settings, updateSettings }: SettingsBinding) {
  const entry = getEditorInlayHintsEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorInlayHints}
      {...entry}
      checked={settings.editorInlayHints !== false}
      onChange={() => updateSettings({ editorInlayHints: settings.editorInlayHints === false })}
    />
  )
}
