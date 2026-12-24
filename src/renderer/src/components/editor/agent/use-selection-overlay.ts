import { useLayoutEffect, useRef } from 'react'
import type { EditorView } from '@codemirror/view'

export function useSelectionOverlay(view: EditorView, visible = true) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel || !visible) {
      return
    }
    function place() {
      if (!panel || !view.dom.isConnected) {
        return
      }
      const bounds = view.dom.getBoundingClientRect()
      const { from, to, head } = view.state.selection.main
      const caret = view.coordsAtPos(head)
      const first = view.coordsAtPos(from) ?? caret
      const last = view.coordsAtPos(to) ?? caret
      const height = panel.offsetHeight
      const left = (caret?.left ?? bounds.left) - bounds.left
      const above = (first?.top ?? bounds.top) - bounds.top - height - 6
      const below = (last?.bottom ?? bounds.bottom) - bounds.top + 6
      const top =
        above >= 4
          ? above
          : below + height <= bounds.height - 4
            ? below
            : (caret?.top ?? bounds.top) < bounds.top + bounds.height / 2
              ? bounds.height - height - 4
              : 4
      panel.style.left = `${Math.max(4, Math.min(left, bounds.width - panel.offsetWidth - 4))}px`
      panel.style.top = `${Math.max(4, Math.min(top, bounds.height - height - 4))}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    observer.observe(view.dom)
    view.scrollDOM.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      view.scrollDOM.removeEventListener('scroll', place)
    }
  }, [view, visible])
  return ref
}
