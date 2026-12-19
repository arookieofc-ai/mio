import type { KeyboardEvent } from 'react'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { useAppStore } from '@/store/index'
import { keybindingMatchesAction } from '../../../../../../shared/keybindings/matching'
import type { FileExplorerRowProjection } from '../tree/file-explorer-row-projection'

export function handleFileExplorerNameFilterKey(
  event: KeyboardEvent<HTMLDivElement>,
  viewport: HTMLDivElement,
  rowProjection: FileExplorerRowProjection,
  setQuery: (query: string) => void,
  selectPath: (path: string) => void,
  scrollToIndex: (index: number) => void,
  showFilter?: () => void,
  closeFilter?: () => void
): void {
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    !(event.target instanceof Element)
  ) {
    return
  }
  const input = event.currentTarget.querySelector<HTMLInputElement>(
    '[data-explorer-query-input="files"]'
  )
  const fromFilter = event.target === input
  const fromTree =
    viewport.contains(event.target) &&
    (event.target === viewport || event.target.closest('[data-file-explorer-row]') !== null)
  if (!input || (!fromFilter && !fromTree)) {
    return
  }

  if (
    keybindingMatchesAction(
      'editor.find',
      event,
      getShortcutPlatform(),
      useAppStore.getState().keybindings
    )
  ) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) {
      showFilter?.()
      input.focus({ preventScroll: true })
      input.select()
    }
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return
  }

  if (event.key === 'Escape' && (input.value || closeFilter)) {
    event.preventDefault()
    event.stopPropagation()
    if (closeFilter) {
      closeFilter()
      return
    }
    setQuery('')
    viewport.focus({ preventScroll: true })
    return
  }

  if (fromFilter) {
    if (event.key === 'ArrowDown' && !event.shiftKey) {
      const first = rowProjection.getRowAtIndex(0)
      if (first) {
        event.preventDefault()
        event.stopPropagation()
        selectPath(first.path)
        viewport.focus({ preventScroll: true })
        scrollToIndex(0)
        requestAnimationFrame(() => {
          if (document.activeElement === viewport) {
            viewport
              .querySelector<HTMLButtonElement>('[data-index="0"] [data-file-explorer-row]')
              ?.focus({
                preventScroll: true
              })
          }
        })
      }
    }
    return
  }

  if (/^[^\s]$/u.test(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    showFilter?.()
    setQuery(input.value + event.key)
    input.focus({ preventScroll: true })
  }
}
