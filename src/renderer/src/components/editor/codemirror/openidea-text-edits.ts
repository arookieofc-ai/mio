import { Text, type ChangeSet } from '@codemirror/state'
import { translate as t } from '@/i18n/i18n'
import {
  toLf,
  detectDominantEol,
  restoreEol
} from '../../../../../shared/editor/saving/editor-end-of-line'
import type { OpenIdeaPosition } from '../../../../../shared/rpc-contract/editor/openidea-params'
import type { OpenIdeaTextEdit } from '../../../../../shared/rpc-contract/editor/openidea-document'
import { openIdeaOffset } from './openidea-text-position'

export type DraftChange = { before: Text; after: Text; changes: ChangeSet }

export function draftChanges(before: Text, after: Text, pending?: DraftChange) {
  if (pending?.before !== before || pending.after !== after) {
    return [{ from: 0, to: before.length, insert: after.toString() }]
  }
  const changes: { from: number; to: number; insert: string }[] = []
  pending.changes.iterChanges((from, to, _fromB, _toB, insert) =>
    changes.push({ from, to, insert: insert.toString() })
  )
  return changes
}

export function documentEditOffset(doc: Text, pos: OpenIdeaPosition): number {
  const offset = openIdeaOffset(doc, pos)
  if (offset === null) {
    throw new Error(t('ideDocument.invalidRange', 'The provider returned an invalid edit range.'))
  }
  return offset
}

export function documentTextChanges(doc: Text, edits: OpenIdeaTextEdit[]) {
  let lastEnd = 0
  const changes = edits
    .map((edit) => ({
      from: documentEditOffset(doc, edit.range.start),
      to: documentEditOffset(doc, edit.range.end),
      insert: edit.new_text
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to)
  for (const { from, to } of changes) {
    if (from < lastEnd || to < from) {
      throw new Error(t('ideDocument.invalidRange', 'The provider returned an invalid edit range.'))
    }
    lastEnd = to
  }
  return changes
}

export function applyDraftTextEdits(source: string, edits: OpenIdeaTextEdit[]) {
  const changes = documentTextChanges(Text.of(source.split('\n')), edits)
  const ending = detectDominantEol(source)
  const parts: string[] = []
  let end = 0
  for (const change of changes) {
    parts.push(source.slice(end, change.from), restoreEol(toLf(change.insert), ending))
    end = change.to
  }
  return parts.join('') + source.slice(end)
}
