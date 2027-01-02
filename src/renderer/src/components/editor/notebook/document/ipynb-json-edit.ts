import { hasByteOrderMark } from '../../../../../../shared/text/byte-order-mark'
import { afterString, afterValue, skipComma, skipSpace } from './ipynb-json-scanner'
import type { ParsedIpynb } from './ipynb-parse'

type Value = { end: number; text: string | null }
type MemberEdit = Value & { keyIndex: number; previousEnd: number; valueStart: number }
type EncodedObject = { end: number; text: string }
type Change = string | null | ((start: number, depth: number) => Value)
type Members = Record<string, Change>
type CellEdit = Record<string, unknown> | 'clear'
export type CellEdits = (CellEdit | undefined)[]
type FormatValue = (value: unknown) => string

export function editIpynbJson(
  notebook: ParsedIpynb,
  edits: CellEdits,
  reorder?: (cells: string[], format: FormatValue) => void,
  minor?: number,
  codeLanguage?: string
): string {
  const text = notebook.sourceText
  const begin = skipSpace(text, hasByteOrderMark(text) ? 1 : 0)
  const layout = /^\{(\r?\n)([ \t]{0,10})/.exec(text.slice(begin, begin + 16))
  const eol = layout?.[1] ?? ''
  const indent = layout?.[2] ?? ''
  const lines: string[] = []
  const line = (depth: number): string => (lines[depth] ??= eol + indent.repeat(depth))
  const format = (value: unknown, depth: number): string => {
    if (value === null) {
      return 'null'
    }
    if (Array.isArray(value) && value.length === 0) {
      return '[]'
    }
    const json = JSON.stringify(value, null, indent)
    return json.includes('\n') ? json.replaceAll('\n', line(depth)) : json
  }

  const nextMember = (end: number): number => skipComma(text, end)

  function object(start: number, patch: Members, depth: number): EncodedObject {
    const keys = Object.keys(patch)
    const lastEdit: number[] = []
    const changes: MemberEdit[] = []
    let end = start + 1
    let pos = skipSpace(text, end)
    while (text[pos] !== '}') {
      const keyEnd = afterString(text, pos)
      const rawKey = text.slice(pos + 1, keyEnd - 1)
      const key: string = rawKey.includes('\\') ? JSON.parse(text.slice(pos, keyEnd)) : rawKey
      const valueStart = skipSpace(text, skipSpace(text, keyEnd) + 1)
      const index = keys.indexOf(key)
      if (index !== -1) {
        const change = patch[keys[index]]
        const updated =
          typeof change === 'function'
            ? change(valueStart, depth + 1)
            : { end: afterValue(text, valueStart), text: change }
        // JSON.parse uses the last occurrence of a duplicate key.
        lastEdit[index] = changes.length
        changes.push({
          keyIndex: index,
          previousEnd: end,
          valueStart,
          end: updated.end,
          text: updated.text
        })
        end = updated.end
      } else {
        end = afterValue(text, valueStart)
      }
      pos = nextMember(end)
    }
    let cursor = start + 1
    let body = ''
    for (let i = 0; i < changes.length; i++) {
      const changed = changes[i]
      if (changed.text !== null && lastEdit[changed.keyIndex] === i) {
        body += text.slice(cursor, changed.valueStart) + changed.text
        cursor = changed.end
      } else if (!body && changed.previousEnd <= cursor) {
        // When removing the first field, drop its following comma instead.
        const comma = skipSpace(text, changed.end)
        cursor = text[comma] === ',' ? comma + 1 : changed.end
      } else {
        body += text.slice(cursor, changed.previousEnd)
        cursor = changed.end
      }
    }
    body += text.slice(cursor, end)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]
      const change = patch[key]
      if (lastEdit[i] !== undefined || change === null) {
        continue
      }
      const updated = typeof change === 'function' ? change(-1, depth + 1).text : change
      if (updated !== null) {
        body += `${body ? ',' : ''}${line(depth + 1)}${JSON.stringify(key)}: ${updated}`
      }
    }
    return { end: pos + 1, text: body ? `{${body}${text.slice(end, pos + 1)}` : '{}' }
  }

  function keepOrDefault(test: (token: string) => boolean, fallback: string): Change {
    return (start) => {
      const end = start < 0 ? 0 : afterValue(text, start)
      return { end, text: start >= 0 && test(text[start]) ? text.slice(start, end) : fallback }
    }
  }

  function clearLanguage(start: number, depth: number): Value {
    if (text[start] !== '{') {
      return { end: start < 0 ? 0 : afterValue(text, start), text: '{}' }
    }
    return object(
      start,
      {
        vscode: (pos, d) => {
          if (pos < 0) {
            return { end: 0, text: null }
          }
          if (text[pos] !== '{') {
            const end = afterValue(text, pos)
            return { end, text: text.slice(pos, end) }
          }
          const next = object(pos, { languageId: null }, d)
          return next.text === '{}' ? { end: next.end, text: null } : next
        }
      },
      depth
    )
  }

  function ensureLanguage(language: string): Change {
    const languageId = JSON.stringify(language)
    return (start, depth) => {
      if (start < 0) {
        return { end: 0, text: format({ vscode: { languageId: language } }, depth) }
      }
      if (text[start] !== '{') {
        const end = afterValue(text, start)
        return { end, text: format({ vscode: { languageId: language } }, depth) }
      }
      return object(
        start,
        {
          vscode: (pos, d) => {
            if (pos < 0) {
              return { end: 0, text: format({ languageId: language }, d) }
            }
            if (text[pos] !== '{') {
              const end = afterValue(text, pos)
              return { end, text: format({ languageId: language }, d) }
            }
            return object(pos, { languageId }, d)
          }
        },
        depth
      )
    }
  }

  const clearOutputs = { outputs: '[]', execution_count: 'null' }
  function cell(start: number, patch: CellEdit, depth: number): EncodedObject {
    if (patch === 'clear') {
      return object(start, clearOutputs, depth)
    }
    const changes: Members = {}
    for (const key of Object.keys(patch)) {
      const value = patch[key]
      changes[key] = value === undefined ? null : format(value, depth + 1)
    }
    if (patch.cell_type === 'code') {
      changes.metadata = codeLanguage === undefined ? clearLanguage : ensureLanguage(codeLanguage)
      changes.outputs = keepOrDefault((token) => token === '[', '[]')
      changes.execution_count = keepOrDefault((token) => /[-0-9]/.test(token), 'null')
    }
    return object(start, changes, depth)
  }

  function array(start: number, depth: number): Value {
    if (text[start] !== '[') {
      return { end: afterValue(text, start), text: null }
    }
    const cells: string[] = []
    let pos = skipSpace(text, start + 1)
    let cursor = start
    let index = 0
    while (text[pos] !== ']') {
      const before = pos
      const patch = edits[index++]
      const item = patch && text[pos] === '{' ? cell(pos, patch, depth + 1) : null
      pos = item?.end ?? afterValue(text, pos)
      if (reorder) {
        cells.push(item?.text ?? text.slice(before, pos))
      } else if (item) {
        cells.push(text.slice(cursor, before), item.text)
        cursor = pos
      }
      pos = nextMember(pos)
    }
    if (!reorder) {
      cells.push(text.slice(cursor, pos + 1))
      return { end: pos + 1, text: cells.join('') }
    }
    reorder(cells, (value) => format(value, depth + 1))
    const space = line(depth + 1)
    return {
      end: pos + 1,
      text: cells.length ? `[${space}${cells.join(`,${space}`)}${line(depth)}]` : '[]'
    }
  }

  const fields: Members = { cells: array }
  if (minor !== undefined) {
    fields.nbformat_minor = String(minor)
  }
  const root = object(begin, fields, 0)
  return text.slice(0, begin) + root.text + text.slice(root.end)
}
