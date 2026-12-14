import { isLatinShortcutKey } from '../../../../../../shared/keybindings/input'

import { BROWSER_KEYBOARD_PROXY_SELECTOR } from '@/lib/text-input/focus/editable-target'

type EditableTargetLike = {
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

/** The typed Latin letter wins; non-Latin layouts fall back to the physical KeyA–KeyZ. */
export function grabActionKeyFromKeyboardEvent(
  event: Pick<KeyboardEvent, 'key' | 'code'>
): 'c' | 's' | null {
  const key = event.key.toLowerCase()
  const letter = isLatinShortcutKey(key)
    ? key
    : (event.code?.match(/^Key([A-Z])$/)?.[1]?.toLowerCase() ?? null)
  return letter === 'c' || letter === 's' ? letter : null
}

export function isEditableKeyboardTarget(target: EventTarget | EditableTargetLike | null): boolean {
  const element =
    target && typeof target === 'object' && ('closest' in target || 'isContentEditable' in target)
      ? (target as EditableTargetLike)
      : null
  // A streamed page's keyboard proxy stands for the page, as a focused webview does.
  if (!element || element.closest?.(BROWSER_KEYBOARD_PROXY_SELECTOR)) {
    return false
  }

  // Mounted browser panes share windows with editor splits; their global shortcuts must respect editable editor surfaces.
  const editableHost = element.closest?.(
    [
      'input',
      'textarea',
      'select',
      '[contenteditable=""]',
      '[contenteditable="true"]',
      '.monaco-editor',
      '.diff-editor',
      '.rich-markdown-editor',
      '.rich-markdown-editor-shell'
    ].join(', ')
  )
  if (editableHost) {
    return true
  }

  return element.isContentEditable === true
}
