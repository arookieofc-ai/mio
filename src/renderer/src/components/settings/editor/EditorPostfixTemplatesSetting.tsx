import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorPostfixTemplatesEntry(t: Translate = translate) {
  return {
    title: t('idePostfix.section', 'Postfix templates'),
    description: t(
      'idePostfix.description',
      'Offer templates that transform the expression before a dot, such as .if or .not.'
    ),
    keywords: translateSearchKeyword(
      'idePostfix.keywords',
      'postfix templates expression snippets completion',
      undefined,
      t
    )
  }
}

export function EditorPostfixTemplatesSetting({ settings, updateSettings }: SettingsBinding) {
  const t = useTranslate()
  const entry = getEditorPostfixTemplatesEntry(t)
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorPostfixTemplates}
      {...entry}
      checked={settings.editorPostfixTemplatesEnabled !== false}
      onChange={() =>
        updateSettings({
          editorPostfixTemplatesEnabled: settings.editorPostfixTemplatesEnabled === false
        })
      }
    />
  )
}
