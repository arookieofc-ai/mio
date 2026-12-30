import { describe, expect, it } from 'vitest'
import { resolveMarkdownLinkTarget } from './markdown-internal-links'

it('keeps line ranges for source and Markdown links', () => {
  expect(resolveMarkdownLinkTarget('src/a.ts#L10-L20', '/repo/README.md', '/repo')).toEqual({
    kind: 'file',
    uri: 'file:///repo/src/a.ts',
    absolutePath: '/repo/src/a.ts',
    relativePath: 'src/a.ts',
    line: 10,
    rangeEnd: { line: 20 },
    column: undefined
  })
  expect(resolveMarkdownLinkTarget('docs/b.md#L5C3-9', '/repo/README.md', '/repo')).toEqual({
    kind: 'markdown',
    absolutePath: '/repo/docs/b.md',
    relativePath: 'docs/b.md',
    line: 5,
    rangeEnd: { line: 9 },
    column: 3
  })
  expect(resolveMarkdownLinkTarget('docs/b.md#L10-install', '/repo/README.md', '/repo')).toEqual({
    kind: 'markdown',
    absolutePath: '/repo/docs/b.md',
    relativePath: 'docs/b.md',
    line: undefined,
    column: undefined
  })
})

describe('strips a trailing :line when the fragment carries a line', () => {
  const file = {
    kind: 'file',
    uri: 'file:///repo/src/a.ts',
    absolutePath: '/repo/src/a.ts',
    relativePath: 'src/a.ts',
    line: 10,
    rangeEnd: { line: 20 },
    column: undefined
  }
  it.each([
    ['src/a.ts:30#L10-L20', '/repo/README.md', '/repo', file],
    ['src/a.ts:30:5#L10-L20', '/repo/README.md', '/repo', file],
    [
      'docs/b.md:12#L5C3-9',
      '/repo/README.md',
      '/repo',
      {
        kind: 'markdown',
        absolutePath: '/repo/docs/b.md',
        relativePath: 'docs/b.md',
        line: 5,
        rangeEnd: { line: 9 },
        column: 3
      }
    ],
    [
      String.raw`C:\repo\src\a.ts:30#L10-L20`,
      String.raw`C:\repo\README.md`,
      null,
      {
        kind: 'file',
        uri: 'file:///C:/repo/src/a.ts',
        absolutePath: 'C:/repo/src/a.ts',
        line: 10,
        rangeEnd: { line: 20 },
        column: undefined
      }
    ]
  ])('%s', (href, source, root, expected) => {
    expect(resolveMarkdownLinkTarget(href, source, root)).toEqual(expected)
  })
})

it('decodes percent-escapes in a Windows drive-path link like its /C:/ spelling', () => {
  const expected = {
    kind: 'file',
    uri: 'file:///C:/Users/John%20Smith/a.ts',
    absolutePath: 'C:/Users/John Smith/a.ts',
    relativePath: undefined,
    line: 3,
    column: undefined
  }
  for (const href of ['C:/Users/John%20Smith/a.ts#L3', '/C:/Users/John%20Smith/a.ts#L3']) {
    expect(resolveMarkdownLinkTarget(href, String.raw`C:\repo\README.md`, null)).toEqual(expected)
  }
})
