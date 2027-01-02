import { describe, expect, it } from 'vitest'

import { createAccumulator, finalize, ingestRgJsonLine } from './text-search'

describe('ingestRgJsonLine', () => {
  const makeMatch = (
    path: string,
    line: number,
    subs: { start: number; end: number }[],
    text = 'abc'
  ) =>
    JSON.stringify({
      type: 'match',
      data: {
        path: { text: path },
        line_number: line,
        lines: { text: `${text}\n` },
        submatches: subs
      }
    })

  it('creates a navigable fallback match when rg omits submatch ranges', () => {
    const acc = createAccumulator()
    const verdict = ingestRgJsonLine(makeMatch('/root/a.ts', 4, [], 'foobar'), '/root', acc, 100)
    expect(verdict).toBe('continue')
    expect(acc.totalMatches).toBe(1)
    const file = Array.from(acc.fileMap.values())[0]
    expect(file.matchCount).toBe(1)
    expect(file.matches).toEqual([{ line: 4, column: 1, matchLength: 1, lineContent: 'foobar' }])
  })

  it('keeps empty-line rg matches navigable when rg omits submatch ranges', () => {
    const acc = createAccumulator()
    ingestRgJsonLine(makeMatch('/root/a.ts', 5, [], ''), '/root', acc, 100)
    const file = Array.from(acc.fileMap.values())[0]
    expect(file.matchCount).toBe(1)
    expect(file.matches).toEqual([{ line: 5, column: 1, matchLength: 0, lineContent: '' }])
  })

  it('stops at maxResults and sets truncated synchronously', () => {
    const acc = createAccumulator()
    const verdict = ingestRgJsonLine(
      makeMatch('/root/a.ts', 1, [
        { start: 0, end: 1 },
        { start: 2, end: 3 },
        { start: 4, end: 5 }
      ]),
      '/root',
      acc,
      2
    )
    expect(verdict).toBe('stop')
    expect(acc.truncated).toBe(true)
    expect(acc.totalMatches).toBe(2)
    expect(Array.from(acc.fileMap.values())[0].matchCount).toBe(2)
  })
})

describe('finalize', () => {
  it('orders files by path, with each folder together, whatever order rg reports them in', () => {
    const acc = createAccumulator()
    for (const path of ['b/two.md', 'a/x/one.md', 'a-b/z.md', 'b/one.md', 'a/y.md']) {
      ingestRgJsonLine(
        JSON.stringify({
          type: 'match',
          data: {
            path: { text: path },
            line_number: 1,
            lines: { text: 'foo\n' },
            submatches: [{ start: 0, end: 3 }]
          }
        }),
        '/root',
        acc,
        100
      )
    }
    expect(finalize(acc).files.map((file) => file.relativePath)).toEqual([
      'a-b/z.md',
      'a/x/one.md',
      'a/y.md',
      'b/one.md',
      'b/two.md'
    ])
  })
})
