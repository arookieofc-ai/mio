import { hasVisibleOverlay } from '@/lib/overlay-interaction/visible-overlay'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { keybindingMatchesAction } from '../../../../shared/keybindings/matching'
import type { KeybindingOverrides } from '../../../../shared/keybindings/types'

function isBlockedSearchShortcutEvent(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.key === 'Process') {
    return true
  }
  if (
    event.target instanceof Element &&
    event.target.closest('[data-shortcut-recorder-active]') !== null
  ) {
    return true
  }
  return hasVisibleOverlay({ ignoreDismissed: true })
}

function getFocusedEventElement(target: EventTarget | null): Element | null {
  const active = document.activeElement
  return active instanceof Element &&
    active !== document.body &&
    active !== document.documentElement
    ? active
    : target instanceof Element
      ? target
      : null
}

/** Handles `page.search` (Mod+F) when focus matches `matchFocus` and no overlay or other editor owns it. */
export function tryHandlePanelFindShortcut(args: {
  event: KeyboardEvent
  platform: NodeJS.Platform
  keybindings: KeybindingOverrides
  inputAttr: string
  matchFocus: (element: Element) => boolean
  onOpen: () => void
}): boolean {
  const { event, platform, keybindings, inputAttr, matchFocus, onOpen } = args
  // This runs on every keydown in the window. Only scan for overlays on a matching shortcut.
  if (
    !keybindingMatchesAction('page.search', event, platform, keybindings) ||
    isBlockedSearchShortcutEvent(event)
  ) {
    return false
  }
  const focused = getFocusedEventElement(event.target)
  if (
    !focused ||
    !matchFocus(focused) ||
    (isEditableTarget(focused) && !focused.hasAttribute(inputAttr))
  ) {
    return false
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  if (!event.repeat) {
    onOpen()
  }
  return true
}
