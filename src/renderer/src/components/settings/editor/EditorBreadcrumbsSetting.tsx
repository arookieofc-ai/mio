import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorBreadcrumbsEntry(t: Translate = translate) {
  return {
    title: t('ideBreadcrumbs.title', 'Code breadcrumbs'),
    description: t(
      'ideBreadcrumbs.description',
      'Show the enclosing classes and functions below the source editor.'
    ),
    keywords: translateSearchKeyword(
      'ideBreadcrumbs.keywords',
      'code breadcrumbs outline symbols navigation',
      undefined,
      t
    )
  }
}

export function EditorBreadcrumbsSetting({ settings, updateSettings }: SettingsBinding) {
  const entry = getEditorBreadcrumbsEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorSymbolBreadcrumbs}
      {...entry}
      checked={settings.editorSymbolBreadcrumbs !== false}
      onChange={() =>
        updateSettings({ editorSymbolBreadcrumbs: settings.editorSymbolBreadcrumbs === false })
      }
    />
  )
}
