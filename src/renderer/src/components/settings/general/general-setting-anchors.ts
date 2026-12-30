import type { SettingsSearchEntry } from '../search/settings-search'
import type { GeneralSubPage } from './general-sub-pages'

const editorSettingAnchors = {
  autoSaveDelay: 'general-editor-auto-save-delay',
  formatOnSave: 'general-editor-format-on-save',
  organizeImportsOnSave: 'general-editor-organize-imports-on-save',
  finalNewline: 'general-editor-final-newline',
  endOfLine: 'general-editor-end-of-line',
  fontFamily: 'general-editor-font-family',
  fontSize: 'general-editor-font-size',
  fontWeight: 'general-editor-font-weight',
  lineHeight: 'general-editor-line-height',
  ligatures: 'general-editor-ligatures',
  fontSmoothing: 'general-editor-font-smoothing',
  editorSaveBeforeRun: 'general-editor-save-before-run',
  editorLiveTemplates: 'general-editor-live-templates',
  editorPostfixTemplates: 'general-editor-postfix-templates',
  editorLanguageServiceMode: 'general-editor-language-service-mode',
  editorLanguageServers: 'general-editor-language-servers',
  editorInlayHints: 'general-editor-inlay-hints',
  editorSemanticHighlighting: 'general-editor-semantic-highlighting',
  editorSymbolOccurrences: 'general-editor-symbol-occurrences',
  editorSymbolBreadcrumbs: 'general-editor-symbol-breadcrumbs',
  editorStickyScroll: 'general-editor-sticky-scroll',
  editorIndentGuides: 'general-editor-indent-guides',
  editorWhitespace: 'general-editor-whitespace',
  editorUsageHints: 'general-editor-usage-hints',
  editorWrap: 'general-editor-word-wrap',
  minimap: 'general-editor-minimap',
  inlineBlame: 'general-editor-inline-blame',
  diffView: 'general-editor-diff-view',
  diffWhitespace: 'general-editor-diff-whitespace',
  collapseUnchanged: 'general-editor-collapse-unchanged',
  diffWrap: 'general-editor-diff-wrap',
  diffTree: 'general-editor-diff-tree',
  markdownView: 'general-editor-markdown-view',
  spellcheck: 'general-editor-spellcheck',
  reviewNotes: 'general-editor-review-notes'
} as const

export const GENERAL_SETTING_ANCHORS = {
  folder: 'general-workspace-folder',
  nesting: 'general-workspace-nesting',
  worktrees: 'general-global-worktree-visibility',
  openIn: 'general-open-in-apps',
  cliSkill: 'general-cli-skill',
  autoSave: 'general-auto-save',
  settingsFile: 'general-settings-file',
  ...editorSettingAnchors
} as const

// A search result for a General sub-page opens that page at this row.
export const GENERAL_SUB_PAGE_ENTRY_ANCHORS: readonly (readonly [GeneralSubPage, string])[] = [
  ['folder', GENERAL_SETTING_ANCHORS.folder],
  ['worktrees', GENERAL_SETTING_ANCHORS.worktrees],
  ['open-in', GENERAL_SETTING_ANCHORS.openIn],
  ['editor', GENERAL_SETTING_ANCHORS.autoSaveDelay]
]

export const GENERAL_SETTING_OWNERS: Readonly<Record<string, GeneralSubPage | null>> = {
  [GENERAL_SETTING_ANCHORS.folder]: 'folder',
  [GENERAL_SETTING_ANCHORS.nesting]: 'folder',
  [GENERAL_SETTING_ANCHORS.worktrees]: 'worktrees',
  [GENERAL_SETTING_ANCHORS.openIn]: 'open-in',
  [GENERAL_SETTING_ANCHORS.autoSave]: null,
  [GENERAL_SETTING_ANCHORS.settingsFile]: null,
  ...Object.fromEntries(
    Object.values(editorSettingAnchors)
      // Match the existing search ownership: inline blame has an anchor but no sub-page owner.
      .filter((id) => id !== editorSettingAnchors.inlineBlame)
      .map((id) => [id, 'editor'] as const)
  ),
  'general-editor-settings': 'editor'
}

export type GeneralSearchDescriptor = {
  sectionId: string
  page: GeneralSubPage | null
  entry: SettingsSearchEntry
}

export function generalSetting(
  sectionId: string,
  entry: SettingsSearchEntry
): GeneralSearchDescriptor {
  return { sectionId, page: GENERAL_SETTING_OWNERS[sectionId] ?? null, entry }
}
