export type EditorLanguageServerSelections = Record<string, string>

const LANGUAGE_ALIASES: Record<string, string> = {
  c: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cjs: 'javascript',
  cts: 'typescript',
  cxx: 'cpp',
  go: 'go',
  h: 'cpp',
  hh: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  javascript: 'javascript',
  javascriptreact: 'javascriptreact',
  js: 'javascript',
  jsx: 'javascriptreact',
  mjs: 'javascript',
  mts: 'typescript',
  py: 'python',
  pyi: 'python',
  python: 'python',
  pyw: 'python',
  rs: 'rust',
  rust: 'rust',
  ts: 'typescript',
  tsx: 'typescriptreact',
  typescript: 'typescript',
  typescriptreact: 'typescriptreact'
}

export function canonicalLanguageServerLanguage(language: string, filePath?: string): string {
  const extension = filePath?.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase()
  const value = language.trim().toLowerCase()
  return LANGUAGE_ALIASES[extension ?? ''] ?? LANGUAGE_ALIASES[value] ?? value
}

export function normalizeEditorLanguageServerSelections(
  value: unknown
): EditorLanguageServerSelections {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  const selections: EditorLanguageServerSelections = {}
  for (const [language, serverId] of Object.entries(value)) {
    if (language.trim().length > 0 && typeof serverId === 'string' && serverId.trim().length > 0) {
      selections[language] = serverId
    }
  }
  return selections
}

export function selectedLanguageServerId(
  selections: EditorLanguageServerSelections | undefined,
  language: string,
  filePath?: string
): string | undefined {
  const key = canonicalLanguageServerLanguage(language, filePath)
  return selections?.[key]
}
