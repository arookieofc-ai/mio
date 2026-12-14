import { detectTerminalComposerDraft } from '../../../shared/terminal/input/terminal-composer-draft'
import type { HeadlessEmulator } from './headless-emulator'
import type { HeadlessTerminalRow } from './headless-terminal-rows'
import type { RuntimeTerminalRowMetadata } from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { TerminalGridReadOptions } from '../../../shared/terminal/viewport/terminal-line-applied-columns'

type TerminalProjectionEmulator = Pick<
  HeadlessEmulator,
  'getBufferTailRows' | 'getVisibleRows' | 'getVisibleBufferRange' | 'getCursorLineContext'
>

function projectTerminalRows(
  rows: HeadlessTerminalRow[],
  limit = rows.length
): {
  lines: string[]
  tailRows: RuntimeTerminalRowMetadata[]
} {
  const lines: string[] = []
  const metadata: RuntimeTerminalRowMetadata[] = []
  let previous = -2
  rows.forEach((row, index) => {
    if (!row.text.trim()) {
      return
    }
    lines.push(row.text.trimEnd())
    metadata.push({
      ...row.metadata,
      trailingSpaces: row.metadata.trailingSpaces + row.text.length - row.text.trimEnd().length,
      wrapped: index === previous + 1 && row.metadata.wrapped
    })
    previous = index
  })
  const start = -limit
  const tailRows = metadata.slice(start)
  if (tailRows[0]) {
    tailRows[0].wrapped = false
  }
  return { lines: lines.slice(start), tailRows }
}

export function projectTerminalTailLines(
  emulator: TerminalProjectionEmulator,
  limit: number
): { lines: string[]; tailRows: RuntimeTerminalRowMetadata[]; draft?: string } {
  const tail = emulator.getBufferTailRows(limit)
  const visible = emulator.getVisibleRows()
  const visibleRange = emulator.getVisibleBufferRange()
  const draft = detectTerminalComposerDraft(emulator.getCursorLineContext())
  if (draft && visibleRange.endExclusive === visibleRange.totalLength) {
    visible[draft.promptRow] = {
      text: draft.promptGlyph,
      metadata: { wrapped: false, trailingSpaces: 0 }
    }
    for (let row = draft.promptRow + 1; row <= draft.endRow; row += 1) {
      visible[row] = { text: '', metadata: { wrapped: false, trailingSpaces: 0 } }
    }
    const scrollbackTail = tail.slice(0, Math.max(0, tail.length - visible.length))
    tail.splice(0, tail.length, ...scrollbackTail, ...visible)
  }
  return {
    ...projectTerminalRows(tail, limit),
    ...(draft ? { draft: draft.text } : {})
  }
}

export function projectTerminalVisibleLines(
  emulator: TerminalProjectionEmulator,
  options?: TerminalGridReadOptions
): {
  lines: string[]
  tailRows: RuntimeTerminalRowMetadata[]
  draft?: string
} {
  const visible = emulator.getVisibleRows(options)
  const draft = detectTerminalComposerDraft(emulator.getCursorLineContext(undefined, options))
  if (draft) {
    visible[draft.promptRow] = {
      text: draft.promptGlyph,
      metadata: { wrapped: false, trailingSpaces: 0 }
    }
    for (let row = draft.promptRow + 1; row <= draft.endRow; row += 1) {
      visible[row] = { text: '', metadata: { wrapped: false, trailingSpaces: 0 } }
    }
  }
  return {
    ...projectTerminalRows(visible),
    ...(draft ? { draft: draft.text } : {})
  }
}

const PROJECTED_PROMPT_GLYPHS: ReadonlySet<string> = new Set(['❯', '›', '»'])

/** Restore blanked drafts before rules inspect what the TUI painted. */
export function restoreProjectedComposerDraft(
  lines: readonly string[],
  draft: string | undefined
): string[] {
  const promptRow = draft ? lines.findLastIndex((line) => PROJECTED_PROMPT_GLYPHS.has(line)) : -1
  if (draft === undefined || promptRow === -1) {
    return [...lines]
  }
  const [first = '', ...rest] = draft.split('\n')
  return [
    ...lines.slice(0, promptRow),
    `${lines[promptRow]} ${first}`,
    ...rest,
    ...lines.slice(promptRow + 1)
  ]
}
