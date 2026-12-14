export const DEFAULT_EDITOR_LANGUAGE_PRESENTATION_SETTINGS = {
  editorIndentGuides: true,
  editorWhitespace: false,
  editorInlayHints: true,
  editorSemanticHighlighting: true,
  editorSymbolOccurrences: true,
  editorSymbolBreadcrumbs: true,
  editorStickyScroll: true,
  editorUsageHints: false
} satisfies Record<string, boolean>

export type EditorLanguagePresentationSettings = Partial<
  Record<keyof typeof DEFAULT_EDITOR_LANGUAGE_PRESENTATION_SETTINGS, boolean>
>
