import type { DiffComment } from '../../../../../../shared/file-review/diff-comment-types'
import { isEcmaWhitespace as isMarkdownReviewCardQuoteWhitespace } from '../../../../../../shared/text/ecma-whitespace'
import { quoteMarkdownNoteExcerpt } from '../../../../../../shared/file-review/diff-comments-format'
import { getDiffCommentLineLabel } from '../../../source-control/review/comments/diff-comment-compat'

const EXCERPT_EDGE_LINES = 4
const MAX_CARD_QUOTE_LENGTH = 60

export type MarkdownReviewNote = DiffComment & { source: 'markdown' }

export function sortMarkdownReviewNotes(
  notes: readonly MarkdownReviewNote[]
): MarkdownReviewNote[] {
  return [...notes].sort((a, b) => {
    const pathCompare = a.filePath.localeCompare(b.filePath)
    if (pathCompare !== 0) {
      return pathCompare
    }
    const startA = a.startLine ?? a.lineNumber
    const startB = b.startLine ?? b.lineNumber
    if (startA !== startB) {
      return startA - startB
    }
    if (a.lineNumber !== b.lineNumber) {
      return a.lineNumber - b.lineNumber
    }
    return a.createdAt - b.createdAt
  })
}

export function getMarkdownReviewExcerpt(
  content: string,
  note: Pick<DiffComment, 'lineNumber' | 'startLine'>
): string {
  const startLine = Math.max(1, note.startLine ?? note.lineNumber)
  const endLine = Math.max(startLine, note.lineNumber)
  const head: string[] = []
  const tail: string[] = []
  let omitted = false
  let lineStart = 0
  // The negated comparisons keep unbounded selections when a supplied line number is NaN.
  for (let lineNumber = 1; lineStart <= content.length && !(lineNumber > endLine); lineNumber++) {
    const newline = content.indexOf('\n', lineStart)
    const index = newline === -1 ? content.length : newline
    if (!(lineNumber < startLine)) {
      const lineEnd = index > lineStart && content.charCodeAt(index - 1) === 13 ? index - 1 : index
      const line = content.slice(lineStart, lineEnd)
      if (head.length < EXCERPT_EDGE_LINES) {
        head.push(line)
      } else {
        if (tail.length === EXCERPT_EDGE_LINES) {
          tail.shift()
          omitted = true
        }
        tail.push(line)
      }
    }
    lineStart = index + 1
  }
  if (omitted) {
    head.push('...')
  }
  if (tail.length > 0) {
    head.push(...tail)
  }
  return head.map((line) => `> ${line}`).join('\n')
}

export function getMarkdownReviewHighlightedText(
  content: string,
  note: Pick<DiffComment, 'lineNumber' | 'selectedText' | 'startLine'>
): string {
  const selectedText = note.selectedText?.trim()
  if (selectedText) {
    return selectedText
  }
  const excerpt = getMarkdownReviewExcerpt(content, note)
  return excerpt.replace(/^> ?/gm, '').trim()
}

export function formatMarkdownReviewCardQuote(text: string | null | undefined): string | undefined {
  if (text === null || text === undefined) {
    return undefined
  }
  return formatBoundedMarkdownReviewCardQuote(text)
}

// Bound whitespace normalization to the card preview, not a potentially huge markdown selection.
function formatBoundedMarkdownReviewCardQuote(text: string): string | undefined {
  let normalized = ''
  let pendingWhitespace = false
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (isMarkdownReviewCardQuoteWhitespace(code)) {
      pendingWhitespace = normalized.length > 0
      continue
    }
    if (pendingWhitespace) {
      normalized += ' '
      pendingWhitespace = false
    }
    normalized += text.charAt(index)
    if (normalized.length > MAX_CARD_QUOTE_LENGTH) {
      return `${normalized.slice(0, MAX_CARD_QUOTE_LENGTH - 3).trimEnd()}...`
    }
  }
  return normalized.length > 0 ? normalized : undefined
}

export function getMarkdownReviewCardQuote(
  content: string,
  note: Pick<DiffComment, 'lineNumber' | 'selectedText' | 'startLine'>
): string | undefined {
  return formatMarkdownReviewCardQuote(getMarkdownReviewHighlightedText(content, note))
}

function escapeMarkdownReviewNoteBody(body: string): string {
  return body
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
}

function formatMarkdownReviewNoteDetails(note: MarkdownReviewNote, content: string): string {
  const excerpt = note.selectedText
    ? quoteMarkdownNoteExcerpt(getMarkdownReviewHighlightedText(content, note))
    : getMarkdownReviewExcerpt(content, note)
  const parts = [
    getDiffCommentLineLabel(note),
    excerpt ? `Excerpt:\n${excerpt}` : null,
    `User comment: "${escapeMarkdownReviewNoteBody(note.body)}"`
  ]
  return parts.filter((part): part is string => part !== null).join('\n')
}

export function formatMarkdownReviewNotes(
  notes: readonly MarkdownReviewNote[],
  content: string
): string {
  const groups = new Map<string, MarkdownReviewNote[]>()
  for (const note of sortMarkdownReviewNotes(notes)) {
    const group = groups.get(note.filePath)
    if (group) {
      group.push(note)
    } else {
      groups.set(note.filePath, [note])
    }
  }

  return [...groups.entries()]
    .map(([filePath, fileNotes]) => {
      // Why: agents need the file once; repeated markdown note blocks waste prompt context.
      return [
        `File: ${filePath}`,
        'Source: markdown',
        '',
        fileNotes.map((note) => formatMarkdownReviewNoteDetails(note, content)).join('\n\n')
      ].join('\n')
    })
    .join('\n\n')
}
