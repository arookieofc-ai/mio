import type { Text } from '@codemirror/state'
import { fencedCode, getInclusiveEndLine } from '../contextual-copy/selection-copy'
import { formatNativeChatQuote } from '../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { formatFileLinkLocation } from '../../../../../shared/file-links/file-link-location'
import type { EditorAgentSource } from './editor-agent-source'

export { MAX_EDITOR_SELECTION } from '../../../../../shared/editor/editor-inline-edit'

export type EditorExcerpt = {
  line: number
  column: number
  endLine: number
  endColumn: number
  text: string
}

export function editorExcerpt(
  doc: Text,
  { from, to }: { from: number; to: number }
): EditorExcerpt {
  const start = doc.lineAt(from)
  const end = doc.lineAt(to)
  return {
    line: start.number,
    column: from - start.from + 1,
    endLine: end.number,
    endColumn: to - end.from + 1,
    text: doc.sliceString(from, to)
  }
}

export function editorSelectionLabel(source: EditorAgentSource, excerpt?: EditorExcerpt) {
  const { relativePath: pathText, view } = source
  const line = excerpt?.line ?? view.state.doc.lineAt(view.state.selection.main.head).number
  // The context protocol uses an exclusive end. Chat links name the last selected line.
  const lastLine = excerpt
    ? getInclusiveEndLine({
        startLineNumber: line,
        startColumn: excerpt.column,
        endLineNumber: excerpt.endLine,
        endColumn: excerpt.endColumn
      })
    : line
  return formatFileLinkLocation({
    pathText,
    line,
    rangeEnd: lastLine > line ? { line: lastLine } : undefined
  })
}

export function editorReference(
  source: EditorAgentSource,
  dirty: boolean,
  excerpt?: EditorExcerpt
) {
  const label = editorSelectionLabel(source, excerpt)
  const header = `${label}${dirty ? ' (unsaved)' : ''}`
  const quote = formatNativeChatQuote(
    excerpt ? `${header}\n${fencedCode(excerpt.text, source.getContext().language)}` : header
  )
  return { label, quote }
}
