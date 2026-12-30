import {
  languageServiceMode,
  type LanguageServiceMode
} from '../../../../../shared/editor/language-service-mode'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { EditorSegmentedSetting } from './EditorSegmentedSetting'

export function getLanguageServiceModeEntry(t: Translate = translate) {
  return {
    title: t('ideResources.title', 'Language services'),
    description: t(
      'ideResources.description',
      'Choose when to load project completions and diagnostics.'
    ),
    keywords: translateSearchKeyword(
      'ideResources.keywords',
      'LSP memory performance diagnostics completion language servers',
      undefined,
      t
    )
  }
}

export function EditorLanguageServiceSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}) {
  const t = useTranslate()
  const mode = languageServiceMode(settings.editorLanguageServiceMode)
  const descriptions = {
    light: t(
      'ideResources.lightDetail',
      'Use local suggestions and syntax checks. Request completion or navigation to load project information.'
    ),
    smart: t(
      'ideResources.smartDetail',
      'Load language services when you edit. Release idle projects after 90 seconds.'
    ),
    full: t(
      'ideResources.fullDetail',
      'Load language services when files open and keep them ready in the background.'
    )
  }
  return (
    <EditorSegmentedSetting<LanguageServiceMode>
      {...getLanguageServiceModeEntry(t)}
      id={GENERAL_SETTING_ANCHORS.editorLanguageServiceMode}
      description={descriptions[mode]}
      value={mode}
      onChange={(editorLanguageServiceMode) => updateSettings({ editorLanguageServiceMode })}
      options={[
        { value: 'light', label: t('ideResources.light', 'Light') },
        { value: 'smart', label: t('ideResources.smart', 'Smart') },
        { value: 'full', label: t('ideResources.full', 'Full') }
      ]}
    />
  )
}
