import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'
import { canReuseGrowingCodeFence } from './comment-markdown-block-pipeline'
import type { MarkdownBlock } from './markdown-top-level-blocks'

const parser = unified().use(remarkParse)

function block(source: string, closedFence = true): MarkdownBlock {
  return {
    start: 0,
    line: 1,
    text: source,
    closedFence,
    tree: parser.parse(source)
  }
}

describe('canReuseGrowingCodeFence', () => {
  it('accepts a complete top-level fenced code block without trailing whitespace', () => {
    const source = '```ts\nconst value = 1\n```\n'

    expect(canReuseGrowingCodeFence(block(source), source)).toBe(true)
  })

  it('keeps repair for trailing whitespace and non-code structures', () => {
    const source = '```ts\nconst value = 1\n```\n'

    expect(canReuseGrowingCodeFence(block(source), `${source} `)).toBe(false)
    expect(canReuseGrowingCodeFence(block(`${source}text`), `${source}text`)).toBe(false)
    expect(canReuseGrowingCodeFence(block(source, false), source)).toBe(false)
  })
})
