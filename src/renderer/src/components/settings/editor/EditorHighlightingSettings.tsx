import { SearchableSwitch } from '@/components/settings/form-controls/SearchableSwitch'
import { GENERAL_SETTING_ANCHORS } from '../general/general-setting-anchors'
import type { SettingsBinding } from '@/components/settings/form-controls/settings-binding'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export function getEditorSemanticHighlightingEntry(t: Translate = translate) {
  return {
    title: t('ideSemanticHighlighting.title', 'Semantic highlighting'),
    description: t(
      'ideSemanticHighlighting.description',
      'Use the language server to color symbols by their role, such as types, functions, and properties.'
    ),
    keywords: translateSearchKeyword(
      'ideSemanticHighlighting.keywords',
      'semantic highlighting syntax colors symbols language server',
      undefined,
      t
    )
  }
}

export function getEditorSymbolOccurrencesEntry(t: Translate = translate) {
  return {
    title: t('ideSymbolOccurrences.title', 'Highlight symbol occurrences'),
    description: t(
      'ideSymbolOccurrences.description',
      'Highlight references to the symbol under the cursor in the current file.'
    ),
    keywords: translateSearchKeyword(
      'ideSymbolOccurrences.keywords',
      'highlight symbol occurrences references reads writes cursor',
      undefined,
      t
    )
  }
}

export function getEditorIndentGuidesEntry(t: Translate = translate) {
  return {
    title: t('ideWhitespace.guides', 'Indent guides'),
    description: t('ideWhitespace.guidesDescription', 'Show vertical lines at indentation levels.'),
    keywords: translateSearchKeyword(
      'ideWhitespace.guidesKeywords',
      'indentation nesting guide tabs',
      undefined,
      t
    )
  }
}

export function getEditorWhitespaceEntry(t: Translate = translate) {
  return {
    title: t('ideWhitespace.characters', 'Whitespace characters'),
    description: t('ideWhitespace.charactersDescription', 'Mark spaces and tabs in source files.'),
    keywords: translateSearchKeyword(
      'ideWhitespace.charactersKeywords',
      'whitespace spaces tabs trailing invisible characters',
      undefined,
      t
    )
  }
}

const highlightingSettings = [
  {
    setting: 'editorSemanticHighlighting',
    anchor: GENERAL_SETTING_ANCHORS.editorSemanticHighlighting,
    entry: getEditorSemanticHighlightingEntry,
    defaultEnabled: true
  },
  {
    setting: 'editorSymbolOccurrences',
    anchor: GENERAL_SETTING_ANCHORS.editorSymbolOccurrences,
    entry: getEditorSymbolOccurrencesEntry,
    defaultEnabled: true
  },
  {
    setting: 'editorIndentGuides',
    anchor: GENERAL_SETTING_ANCHORS.editorIndentGuides,
    entry: getEditorIndentGuidesEntry,
    defaultEnabled: true
  },
  {
    setting: 'editorWhitespace',
    anchor: GENERAL_SETTING_ANCHORS.editorWhitespace,
    entry: getEditorWhitespaceEntry,
    defaultEnabled: false
  }
] as const

export function EditorHighlightingSettings({ settings, updateSettings }: SettingsBinding) {
  const t = useTranslate()
  return highlightingSettings.map(({ setting, anchor, entry: getEntry, defaultEnabled }) => {
    const entry = getEntry(t)
    const enabled = settings[setting] ?? defaultEnabled
    return (
      <SearchableSwitch
        key={anchor}
        id={anchor}
        {...entry}
        checked={enabled}
        onChange={() => updateSettings({ [setting]: !enabled })}
      />
    )
  })
}
