import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import {
  detectDominantEol,
  restoreEol,
  type EditorLineEnding
} from '../../../../../shared/editor/saving/editor-end-of-line'
import {
  BYTE_ORDER_MARK,
  hasByteOrderMark,
  withByteOrderMarkOf
} from '../../../../../shared/text/byte-order-mark'

type FileFormat = { bom: string; ending: EditorLineEnding }

function fileFormat(content: string, previous?: FileFormat): FileFormat {
  // Retain the file format while the user has temporarily cleared the buffer.
  if (!content && previous) {
    return previous
  }
  return {
    bom: hasByteOrderMark(content) ? BYTE_ORDER_MARK : '',
    ending: previous && !content.includes('\n') ? previous.ending : detectDominantEol(content)
  }
}

const changeFormat = StateEffect.define<FileFormat>()
const formatField = StateField.define<FileFormat>({
  create: () => fileFormat(''),
  update(format, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(changeFormat)) {
        return effect.value
      }
    }
    return format
  }
})

export function initialFileFormat(content: string) {
  const initial = fileFormat(content)
  return formatField.init(() => initial)
}

export function syncFileFormat(state: EditorState, content: string) {
  const previous = state.field(formatField)
  const next = fileFormat(content, previous)
  return next.bom === previous.bom && next.ending === previous.ending
    ? undefined
    : changeFormat.of(next)
}

function serialize(text: string, { bom, ending }: FileFormat): string {
  return withByteOrderMarkOf(bom, restoreEol(text, ending))
}

export function restoreSourceFormat(original: string, text: string): string {
  return serialize(text, fileFormat(original))
}

export function codeMirrorFileText(state: EditorState): string {
  return serialize(state.doc.toString(), state.field(formatField))
}
