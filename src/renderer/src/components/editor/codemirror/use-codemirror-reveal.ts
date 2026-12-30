import { useEffect, type RefObject } from 'react'
import { EditorView } from '@codemirror/view'
import type { FileRangeEnd } from '../../../../../shared/file-links/file-link-location'
import { useAppStore } from '@/store'
import { mapLfPosition } from './codemirror-reveal-position'
import { computeRevealSelectionRange } from './codemirror-view-state'

export type CodeMirrorRevealProps = {
  content: string
  passiveMirror?: boolean
  revealLine?: number
  revealColumn?: number
  revealMatchLength?: number
  revealRangeEnd?: FileRangeEnd
  revealLfPosition?: boolean
}

export function useCodeMirrorReveal(
  viewRef: RefObject<EditorView | null>,
  {
    content,
    passiveMirror,
    revealLine,
    revealColumn,
    revealMatchLength,
    revealRangeEnd,
    revealLfPosition
  }: CodeMirrorRevealProps
) {
  useEffect(() => {
    const view = viewRef.current
    if (!view || !revealLine || revealLine < 1) {
      return
    }
    const { line, column } = mapLfPosition(content, revealLine, revealColumn ?? 1, revealLfPosition)
    const range = computeRevealSelectionRange(
      view.state.doc,
      line,
      column,
      revealMatchLength,
      revealRangeEnd
    )
    view.dispatch({
      selection: range,
      effects: EditorView.scrollIntoView(range.anchor, { y: 'center' })
    })
    if (!passiveMirror) {
      view.focus()
      useAppStore.getState().setPendingEditorReveal(null)
    }
  }, [
    viewRef,
    content,
    passiveMirror,
    revealColumn,
    revealLfPosition,
    revealLine,
    revealMatchLength,
    revealRangeEnd
  ])
}
