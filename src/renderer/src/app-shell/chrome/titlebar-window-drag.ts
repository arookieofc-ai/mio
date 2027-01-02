import type React from 'react'

const NON_DRAG_INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"], [contenteditable="true"]'

export type TauriDragRegionProps = {
  'data-tauri-drag-region'?: ''
}

export function tauriDragRegionProps(enabled: boolean): TauriDragRegionProps {
  return enabled ? { 'data-tauri-drag-region': '' } : {}
}

/** Toggle desktop window maximize when double-clicking empty titlebar chrome. */
export function handleTitlebarDoubleClick(
  event: Pick<React.MouseEvent, 'target' | 'defaultPrevented'>,
  enabled: boolean
): void {
  if (!enabled || event.defaultPrevented) {
    return
  }
  if (document.documentElement.hasAttribute('data-regular-terminal-input-focused')) {
    return
  }
  const target = event.target
  if (target instanceof Element && target.closest(NON_DRAG_INTERACTIVE_SELECTOR)) {
    return
  }
  void window.api?.ui?.maximize?.()
}
