import { Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { toLf } from '../../../../../shared/editor/saving/editor-end-of-line'
import { stripByteOrderMark } from '../../../../../shared/text/byte-order-mark'
import { externalSyncAnnotation } from './breakpoint-gutter'
import { syncFileFormat } from './codemirror-file-format'
import { codeMirrorPropSyncChanges } from './codemirror-prop-sync-changes'

export function synchronizeCodeMirrorContent(
  view: EditorView,
  content: string,
  followTail: boolean
) {
  const previous = view.state.doc.toString()
  const next = toLf(stripByteOrderMark(content))
  const effects = syncFileFormat(view.state, content)
  if (next === previous) {
    if (effects) {
      view.dispatch({ effects })
    }
    return
  }
  const scroller = view.scrollDOM
  const wasNearBottom =
    followTail && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 48
  view.dispatch({
    effects,
    changes: followTail
      ? { from: 0, to: previous.length, insert: next }
      : codeMirrorPropSyncChanges(previous, next),
    annotations: [externalSyncAnnotation.of(true), Transaction.addToHistory.of(false)]
  })
  if (wasNearBottom) {
    requestAnimationFrame(() => {
      if (view.dom.isConnected) {
        scroller.scrollTop = scroller.scrollHeight
      }
    })
  }
}
