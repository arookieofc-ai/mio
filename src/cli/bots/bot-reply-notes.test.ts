import { describe, expect, it } from 'vitest'
import { readReplyNotes } from './bot-reply-notes'

// Repeated flags arrive joined, as the CLI's parser hands them over.
const flags = (entries: Record<string, string | string[]>) =>
  new Map<string, string | boolean>(
    Object.entries(entries).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.join('\u0000') : value
    ])
  )

describe('mio bot reply --note', () => {
  it('reads path:line:text notes, and nothing without --note', () => {
    expect(readReplyNotes(flags({}))).toBeUndefined()
    expect(readReplyNotes(flags({ note: ['src/a.ts:1:looks good'] }))).toEqual({
      comments: [{ path: 'src/a.ts', line: 1, body: 'looks good' }]
    })
  })

  it('refuses a present but blank note before anything posts', () => {
    const refusal = (entries: Record<string, string | string[]>) => {
      try {
        readReplyNotes(flags(entries))
        return null
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    expect(refusal({ note: [''] })).toMatch(/Missing value for --note/)
    expect(refusal({ note: ['src/a.ts:1:looks good', ''] })).toMatch(/Missing value for --note/)
    expect(refusal({ note: ['   '] })).toMatch(/Missing value for --note/)
  })
})
