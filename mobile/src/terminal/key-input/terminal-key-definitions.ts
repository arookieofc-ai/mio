import type { Translate } from '../../i18n/mobile-i18n'
import type { TerminalAccessoryKey, TerminalShortcutSpecialKey } from './terminal-accessory-keys'

const FUNCTION_KEY_LABELS = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, `F${i + 1}`])
)

export const SPECIAL_KEY_LABELS: Record<string, string> = {
  escape: 'Esc',
  tab: 'Tab',
  enter: 'Enter',
  backspace: '⌫',
  delete: 'Del',
  insert: 'Ins',
  arrowUp: '↑',
  arrowDown: '↓',
  arrowLeft: '←',
  arrowRight: '→',
  home: 'Home',
  end: 'End',
  pageUp: 'PgUp',
  pageDown: 'PgDn',
  space: 'Space',
  ...FUNCTION_KEY_LABELS
}

const SPECIAL_KEY_ACCESSIBILITY_LABELS: Record<string, string> = {
  escape: 'Escape',
  tab: 'Tab',
  enter: 'Enter',
  backspace: 'Backspace',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageUp: 'Page up',
  pageDown: 'Page down',
  space: 'Space',
  ...FUNCTION_KEY_LABELS
}

const forwardDeleteLabel = (t: Translate) =>
  t('terminal.keyDefinitions.forwardDelete', 'Forward delete')

const TRANSLATED_SPECIAL_KEY_ACCESSIBILITY_LABELS: Record<string, (t: Translate) => string> = {
  delete: forwardDeleteLabel,
  arrowUp: (t) => t('terminal.keyDefinitions.arrowUp', 'Arrow up'),
  arrowDown: (t) => t('terminal.keyDefinitions.arrowDown', 'Arrow down'),
  arrowLeft: (t) => t('terminal.keyDefinitions.arrowLeft', 'Arrow left'),
  arrowRight: (t) => t('terminal.keyDefinitions.arrowRight', 'Arrow right')
}

export function terminalSpecialKeyAccessibilityLabel(id: string, t: Translate): string {
  return (
    TRANSLATED_SPECIAL_KEY_ACCESSIBILITY_LABELS[id]?.(t) ??
    SPECIAL_KEY_ACCESSIBILITY_LABELS[id] ??
    id
  )
}

const CONTROL_KEYS = {
  ctrlC: { label: 'Ctrl+C', bytes: '\x03' },
  ctrlD: { label: 'Ctrl+D', bytes: '\x04' },
  ctrlL: { label: 'Ctrl+L', bytes: '\x0c' },
  ctrlZ: { label: 'Ctrl+Z', bytes: '\x1a' },
  ctrlR: { label: 'Ctrl+R', bytes: '\x12' },
  ctrlA: { label: 'Ctrl+A', bytes: '\x01' },
  ctrlE: { label: 'Ctrl+E', bytes: '\x05' },
  ctrlW: { label: 'Ctrl+W', bytes: '\x17' },
  ctrlU: { label: 'Ctrl+U', bytes: '\x15' }
}

type KeyTranslator = (t: Translate) => string
const TRANSLATED_ACCESSORY_KEY_ACCESSIBILITY_LABELS: Record<string, KeyTranslator> &
  Record<keyof typeof CONTROL_KEYS, KeyTranslator> = {
  delete: forwardDeleteLabel,
  arrowUp: (t) => t('terminal.keyDefinitions.accessoryArrowUp', 'Arrow Up'),
  arrowDown: (t) => t('terminal.keyDefinitions.accessoryArrowDown', 'Arrow Down'),
  arrowLeft: (t) => t('terminal.keyDefinitions.accessoryArrowLeft', 'Arrow Left'),
  arrowRight: (t) => t('terminal.keyDefinitions.accessoryArrowRight', 'Arrow Right'),
  ctrlC: (t) => t('terminal.keyDefinitions.interruptTerminal', 'Interrupt terminal'),
  ctrlD: (t) => t('terminal.keyDefinitions.sendEof', 'Send EOF'),
  ctrlL: (t) => t('terminal.keyDefinitions.clearScreen', 'Clear screen'),
  ctrlZ: (t) => t('terminal.keyDefinitions.suspendProcess', 'Suspend process'),
  ctrlR: (t) => t('terminal.keyDefinitions.reverseSearch', 'Reverse search'),
  ctrlA: (t) => t('terminal.keyDefinitions.startOfLine', 'Start of line'),
  ctrlE: (t) => t('terminal.keyDefinitions.endOfLine', 'End of line'),
  ctrlW: (t) => t('terminal.keyDefinitions.deleteWordBackward', 'Delete word backward'),
  ctrlU: (t) => t('terminal.keyDefinitions.clearLineBeforeCursor', 'Clear line before cursor')
}

export function terminalAccessoryKeyAccessibilityLabel(
  key: TerminalAccessoryKey,
  t: Translate
): string | undefined {
  return TRANSLATED_ACCESSORY_KEY_ACCESSIBILITY_LABELS[key.id]?.(t) ?? key.accessibilityLabel
}

export const TERMINAL_SHORTCUT_SPECIAL_KEY_DEFINITIONS: TerminalShortcutSpecialKey[] =
  Object.entries(SPECIAL_KEY_LABELS).map(([id, label]) => ({ id, label }))

function repeatableArrow(id: string, bytes: string): TerminalAccessoryKey {
  return { id, label: SPECIAL_KEY_LABELS[id], bytes, repeatable: true }
}

export const TERMINAL_ACCESSORY_KEY_DEFINITIONS: TerminalAccessoryKey[] = [
  { id: 'escape', label: 'Esc', bytes: '\x1b', accessibilityLabel: 'Escape' },
  { id: 'tab', label: 'Tab', bytes: '\t', accessibilityLabel: 'Tab' },
  { id: 'enter', label: 'Enter', bytes: '\r', accessibilityLabel: 'Enter' },
  { id: 'shiftTab', label: '⇧Tab', bytes: '\x1b[Z', accessibilityLabel: 'Shift Tab' },
  { id: 'space', label: 'Space', bytes: ' ', accessibilityLabel: 'Space' },
  { id: 'backspace', label: '⌫', bytes: '\x7f', accessibilityLabel: 'Backspace', repeatable: true },
  {
    id: 'delete',
    label: 'Del',
    bytes: '\x1b[3~',
    repeatable: true
  },
  repeatableArrow('arrowUp', '\x1b[A'),
  repeatableArrow('arrowDown', '\x1b[B'),
  repeatableArrow('arrowLeft', '\x1b[D'),
  repeatableArrow('arrowRight', '\x1b[C'),
  ...Object.entries(CONTROL_KEYS).map(([id, key]) => ({ id, ...key }))
]
