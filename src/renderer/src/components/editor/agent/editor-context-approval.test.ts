import { expect, it, vi } from 'vitest'
import { editorContextApproval } from './editor-context-approval'

it('limits repeated reads to one connection, transport and exact snapshot for a fixed five minutes', () => {
  const request = {
    kind: 'request',
    via: 'local-cli',
    scope: 'selection',
    id: 'first',
    sessionId: 'connection'
  } as const
  const data = {
    scope: 'selection',
    file: { path: 'app.ts', language: 'typescript', dirty: false },
    selection: { line: 1, column: 1, endLine: 1, endColumn: 4, text: 'foo' }
  } as const
  vi.useFakeTimers()
  try {
    expect(editorContextApproval({ ...request, sessionId: undefined }, data)).toBeUndefined()
    const approval = editorContextApproval(request, data)!
    const next = { ...request, id: 'next' }
    expect(approval.allows({ ...next, sessionId: 'other' }, data)).toBe(false)
    expect(approval.allows({ ...next, via: 'paired-cli' }, data)).toBe(false)
    expect(approval.allows({ ...next, scope: 'files' }, data)).toBe(false)
    expect(approval.allows(next, { ...data, file: { ...data.file, dirty: true } })).toBe(false)
    expect(approval.allows(next, { ...data, selection: { ...data.selection, text: 'bar' } })).toBe(
      false
    )
    vi.advanceTimersByTime(299_999)
    expect(approval.allows(next, structuredClone(data))).toBe(true)
    vi.advanceTimersByTime(1)
    expect(approval.allows(next, data)).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
