import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getFormatOnSaveSearchEntry(t: Translate = translate) {
  return {
    title: t('settings.editorFormatOnSave.47b45a6179', 'Format on save'),
    description: t(
      'settings.editorFormatOnSave.description',
      'Format before manual saves and auto save. Use the project formatter command when configured, or the IDE formatter for trusted projects.'
    ),
    keywords: translateSearchKeyword(
      'settings.editorFormatOnSave.keywords',
      'formatter format on save prettier biome gofmt',
      undefined,
      t
    )
  }
}

function EditorFormatOnSaveSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const t = useTranslate()
  const entry = getFormatOnSaveSearchEntry(t)
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.formatOnSave}
      {...entry}
      checked={settings.editorFormatOnSave === true}
      onChange={() => updateSettings({ editorFormatOnSave: !settings.editorFormatOnSave })}
    />
  )
}

export function getOrganizeImportsOnSaveSearchEntry(t: Translate = translate) {
  return {
    title: t('settings.editorOrganizeImportsOnSave.title', 'Organize imports on save'),
    description: t(
      'settings.editorOrganizeImportsOnSave.description',
      'Organize imports on manual saves and when Save before running is enabled. Requires a trusted project and a language provider.'
    ),
    keywords: translateSearchKeyword(
      'settings.editorOrganizeImportsOnSave.keywords',
      'organize optimize imports save language server',
      undefined,
      t
    )
  }
}

function EditorOrganizeImportsOnSaveSetting({
  settings,
  updateSettings
}: SettingsBinding): React.JSX.Element {
  const entry = getOrganizeImportsOnSaveSearchEntry(useTranslate())
  return (
    <SearchableSwitch
      id={GENERAL_SETTING_ANCHORS.organizeImportsOnSave}
      {...entry}
      checked={settings.editorOrganizeImportsOnSave === true}
      onChange={() =>
        updateSettings({ editorOrganizeImportsOnSave: !settings.editorOrganizeImportsOnSave })
      }
    />
  )
}

export function EditorSourceSaveActionSettings(props: SettingsBinding): React.JSX.Element {
  return (
    <>
      <EditorFormatOnSaveSetting {...props} />
      <EditorOrganizeImportsOnSaveSetting {...props} />
    </>
  )
}
