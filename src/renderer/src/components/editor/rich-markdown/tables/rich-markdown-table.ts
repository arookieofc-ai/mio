import { renderTableToMarkdown, Table } from '@tiptap/extension-table'
import {
  createMarkdownCodeSpanScanner,
  skipMarkdownBacktickRun
} from '../../../../../../shared/markdown/markdown-code-span-scanner'

const tokenizer = Table.config.markdownTokenizer

function protectCodeWhitespace(markdown: string, save: (value: string) => string): string {
  if (!markdown.includes('`') || !/  |[^\S \r\n]/.test(markdown)) {
    return markdown.replace(/\0/g, save)
  }
  const spans = createMarkdownCodeSpanScanner(markdown)
  let result = ''
  let start = 0
  for (let i = markdown.indexOf('`'); i !== -1; i = markdown.indexOf('`', i)) {
    const end = spans.findSpanEnd(i)
    if (end === null) {
      i = skipMarkdownBacktickRun(markdown, i)
      continue
    }
    result += markdown.slice(start, i).replace(/\0/g, save)
    result += markdown.slice(i, end).replace(/\0| {2,}|[^\S \r\n]/g, save)
    start = end
    i = end
  }
  return result + markdown.slice(start).replace(/\0/g, save)
}

export const RichMarkdownTable = Table.extend({
  renderMarkdown(node, helpers) {
    // Tiptap collapses whitespace before padding columns. Preserve widths and literal NULs in order.
    let saved = ''
    const save = (value: string): string => {
      saved += value
      return '\0'.repeat(value.length)
    }
    const table = renderTableToMarkdown(node, {
      ...helpers,
      renderChildren: (nodes, separator) =>
        protectCodeWhitespace(helpers.renderChildren(nodes, separator), save)
    })
    let index = 0
    return saved ? table.replace(/\0/g, () => saved[index++]) : table
  },
  markdownTokenizer:
    tokenizer && typeof tokenizer !== 'function'
      ? {
          ...tokenizer,
          start(source) {
            const firstEnd = source.indexOf('\n')
            if (firstEnd === -1) {
              return -1
            }
            const secondEnd = source.indexOf('\n', firstEnd + 1)
            // Upstream tests only two lines, but splits the entire remaining document.
            const prefix = secondEnd === -1 ? source : source.slice(0, secondEnd)
            return typeof tokenizer.start === 'function' ? tokenizer.start(prefix) : -1
          }
        }
      : tokenizer
})
