type KeyText = {
  alias?: string
  label?: string
  macLabel?: string
}

type PunctuationText = KeyText & { label: string; shifted?: string }

// Aliases work in typed bindings. Shifted characters below identify actual Shift key events only.
const PUNCTUATION_TEXT: Record<string, PunctuationText> = {
  BracketLeft: { label: '[', alias: '{' },
  BracketRight: { label: ']', alias: '}' },
  Minus: { label: '-' },
  Underscore: { label: '_' },
  Equal: { label: '=' },
  Plus: { label: '+' },
  Comma: { label: ',', shifted: '<' },
  Period: { label: '.', shifted: '>' },
  Slash: { label: '/', shifted: '?' },
  Backslash: { label: '\\', shifted: '|' },
  Semicolon: { label: ';', shifted: ':' },
  Quote: { label: "'", shifted: '"' },
  Backquote: { label: '\x60', shifted: '~' }
}

const KEY_TEXT: Record<string, KeyText> = {
  ...PUNCTUATION_TEXT,
  Enter: { alias: 'RETURN' },
  Escape: { alias: 'ESC', label: 'Esc' },
  Space: { alias: 'SPACEBAR' },
  PageUp: { alias: 'PGUP' },
  PageDown: { alias: 'PGDN' },
  ArrowLeft: { alias: 'LEFT', label: '←' },
  ArrowRight: { alias: 'RIGHT', label: '→' },
  ArrowUp: { alias: 'UP', label: '↑' },
  ArrowDown: { alias: 'DOWN', label: '↓' },
  Backspace: { macLabel: '⌫' },
  Delete: { alias: 'DEL' },
  Insert: { alias: 'INS' },
  Tab: {},
  NumpadAdd: { alias: 'ADD', label: 'Numpad +' },
  NumpadSubtract: { alias: 'SUBTRACT', label: 'Numpad -' }
}

const ALIAS_TOKENS = new Map<string, string>()
for (const [token, { alias }] of Object.entries(KEY_TEXT)) {
  ALIAS_TOKENS.set(token.toUpperCase(), token)
  if (alias) {
    ALIAS_TOKENS.set(alias, token)
  }
}
const SHIFTED_TOKENS: Record<string, string> = {}
for (const [token, { label, shifted }] of Object.entries(PUNCTUATION_TEXT)) {
  ALIAS_TOKENS.set(label, token)
  if (shifted) {
    SHIFTED_TOKENS[shifted] = token
  }
}

export const punctuationKeyTokens = (): string[] => Object.keys(PUNCTUATION_TEXT)
export const keyTokenFromAlias = (upper: string): string | null => ALIAS_TOKENS.get(upper) ?? null
export const keyTokenFromShiftedPunctuation = (key: string): string | null =>
  SHIFTED_TOKENS[key] ?? null

export function formatKeyToken(token: string, isMac: boolean): string {
  const text = KEY_TEXT[token]
  return (isMac ? text?.macLabel : undefined) ?? text?.label ?? token
}
