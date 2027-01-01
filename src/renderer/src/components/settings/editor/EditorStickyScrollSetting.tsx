import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorStickyScrollEntry(t: Translate = translate) {
  return {
    title: t('ideStickyScroll.title', 'Sticky scroll'),
    description: t(
      'ideStickyScroll.description',
      'Keep enclosing code headers visible at the top of the editor while scrolling.'
    ),
    keywords: translateSearchKeyword(
      'ideStickyScroll.keywords',
      'sticky scroll scope headers',
      undefined,
      t
    )
  }
}

export function EditorStickyScrollSetting({ settings, updateSettings }: SettingsBinding) {
  const entry = getEditorStickyScrollEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.editorStickyScroll}
      {...entry}
      checked={settings.editorStickyScroll !== false}
      onChange={() => updateSettings({ editorStickyScroll: settings.editorStickyScroll === false })}
    />
  )
}
