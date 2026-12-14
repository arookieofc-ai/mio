export function positionEditorContextMenu(
  menu: { x: number; y: number } | null,
  panel: Element | null,
  applyPosition: (position: { x: number; y: number }) => void
): void {
  if (!menu || !panel) {
    return
  }
  // Why: the body portal escapes clipping ancestors; keep the measured panel in the viewport.
  const rect = panel.getBoundingClientRect()
  applyPosition({
    x: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)),
    y: Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))
  })
}

export function listenForDomContextMenuDismissal(
  onPointerDown: (event: PointerEvent) => void,
  onKeyDown: (event: KeyboardEvent) => void,
  close: () => void
): () => void {
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('blur', close)
  window.addEventListener('resize', close)
  return () => {
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('blur', close)
    window.removeEventListener('resize', close)
  }
}
