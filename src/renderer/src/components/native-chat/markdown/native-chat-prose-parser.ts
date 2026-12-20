import type { Root } from 'mdast'
import type { Processor } from 'unified'

const PROSE = /^\p{L}[\p{L}\p{N} ,.!?'’“”‘，。！？、：；（）…-]*$/u

function linePosition(line: number, offset: number, length: number) {
  return {
    start: { line, column: 1, offset },
    end: { line, column: length + 1, offset: offset + length }
  }
}

function proseTree(source: string): Root | undefined {
  if (!source) {
    return undefined
  }
  const children: Root['children'] = []
  let line = 1
  let offset = 0
  while (offset < source.length) {
    const newline = source.indexOf('\n', offset)
    const end = newline === -1 ? source.length : newline
    const text = source.slice(offset, end)
    if (!PROSE.test(text) || /www\./i.test(text)) {
      return undefined
    }
    const value = text.trimEnd()
    children.push({
      type: 'paragraph',
      position: linePosition(line, offset, text.length),
      children: [{ type: 'text', value, position: linePosition(line, offset, value.length) }]
    })
    if (newline === -1) {
      break
    }
    offset = newline + 1
    line++
    if (offset < source.length) {
      if (source[offset] !== '\n') {
        return undefined
      }
      offset++
      line++
    }
  }
  return {
    type: 'root',
    position: {
      start: { line: 1, column: 1, offset: 0 },
      end: { line, column: source.length - offset + 1, offset: source.length }
    },
    children
  }
}

export function remarkNativeChatProse(this: Processor): void {
  const parse = this.parser
  if (parse) {
    this.parser = (source, file) => proseTree(source) ?? parse(source, file)
  }
}
