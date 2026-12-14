import {
  createMarkdownFenceTracker,
  findMarkdownLineEnd,
  skipMarkdownLineBreak
} from '../../markdown/markdown-fence-scanner'
import { ownRetainedString } from '../../text/own-retained-string'
import type { SkillFrontmatterSummary } from './skills'

type FrontmatterValue = string | string[]

function stripQuotePair(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(["\\])/g, '$1')
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  return trimmed
}

function parseYamlFrontmatter(raw: string): Record<string, FrontmatterValue> {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r$/, '').split('\n')
  const data: Record<string, FrontmatterValue> = {}
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!match) {
      index += 1
      continue
    }

    const key = match[1]
    const value = match[2].trim()
    if (value === '|' || value === '|-' || value === '>' || value === '>-') {
      const block: string[] = []
      index += 1
      while (index < lines.length && /^(?:\s{2,}|\s*$)/.test(lines[index])) {
        block.push(lines[index].replace(/^\s{2}/, ''))
        index += 1
      }
      data[key] = block
        .join(value.startsWith('>') ? ' ' : '\n')
        .replace(/\s+/g, ' ')
        .trim()
      continue
    }

    if (value === '') {
      const items: string[] = []
      index += 1
      while (index < lines.length) {
        const itemMatch = /^\s*-\s*(.+)$/.exec(lines[index])
        if (!itemMatch) {
          break
        }
        items.push(stripQuotePair(itemMatch[1]))
        index += 1
      }
      if (items.length > 0) {
        data[key] = items
        continue
      }
      data[key] = ''
      continue
    }

    const isPlainScalar = !/^["']/.test(value)
    const folded = [value]
    index += 1
    // YAML folds a scalar's more-indented continuation lines into one space-joined value;
    // a plain scalar ends at an inline ' #' comment.
    while (index < lines.length && /^\s+[^\s#]/.test(lines[index])) {
      const continuation = lines[index].trim()
      index += 1
      const commentStart = isPlainScalar ? continuation.search(/\s#/) : -1
      if (commentStart !== -1) {
        folded.push(continuation.slice(0, commentStart))
        break
      }
      folded.push(continuation)
    }
    data[key] = stripQuotePair(folded.join(' '))
  }
  return data
}

const HEADING_LINE = /^#\s+(.+)$/

type BodyFallbacks = { heading: string | null; paragraph: string | null }

/** Reads the first heading and paragraph outside fenced code in one pass that stops once each
 *  requested one is found. */
function readBodyFallbacks(
  body: string,
  wantsHeading: boolean,
  wantsParagraph: boolean
): BodyFallbacks {
  const fence = createMarkdownFenceTracker()
  const paragraph: string[] = []
  let heading: string | null = null
  let paragraphDone = !wantsParagraph
  let lineStart = 0
  while (!paragraphDone || (wantsHeading && heading === null)) {
    const lineEnd = findMarkdownLineEnd(body, lineStart)
    const fenced = fence.consumeRange(body, lineStart, lineEnd) || fence.insideFence
    if (wantsHeading && heading === null && !fenced && body[lineStart] === '#') {
      heading = HEADING_LINE.exec(body.slice(lineStart, lineEnd))?.[1].trim() || null
    }
    if (!paragraphDone) {
      const trimmed = fenced ? '' : body.slice(lineStart, lineEnd).trim()
      // Fence lines the tracker ignores (list-nested, 4+ spaces) still end the paragraph.
      if (
        !trimmed ||
        trimmed.startsWith('#') ||
        trimmed.startsWith('```') ||
        trimmed.startsWith('~~~')
      ) {
        paragraphDone = paragraph.length > 0
      } else {
        paragraph.push(trimmed)
        paragraphDone = paragraph.join(' ').length > 240
      }
    }
    if (lineEnd >= body.length) {
      break
    }
    lineStart = skipMarkdownLineBreak(body, lineEnd)
  }
  return { heading, paragraph: paragraph.length > 0 ? paragraph.join(' ') : null }
}

export function summarizeSkillMarkdown(markdown: string): SkillFrontmatterSummary {
  const normalized = markdown.replace(/^\uFEFF/, '')
  const frontmatterMatch = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(normalized)
  const body = frontmatterMatch ? normalized.slice(frontmatterMatch[0].length) : normalized
  const frontmatter = frontmatterMatch ? parseYamlFrontmatter(frontmatterMatch[1]) : {}
  const nameValue = frontmatter.name
  const descriptionValue = frontmatter.description
  const declaredName = typeof nameValue === 'string' && nameValue.trim() ? nameValue.trim() : null
  const declaredDescription =
    typeof descriptionValue === 'string' && descriptionValue.trim() ? descriptionValue.trim() : null
  const fallback = readBodyFallbacks(body, !declaredName, !declaredDescription)
  const name = declaredName ?? fallback.heading
  const description = declaredDescription ?? fallback.paragraph
  // Cached summaries must not pin the decoded SKILL.md they were sliced from.
  return {
    name: name ? ownRetainedString(name) : null,
    description: description ? ownRetainedString(description) : null
  }
}

/** The name and description a SKILL.md declares in frontmatter; null when either is missing, so
 *  arbitrary text never stands in for them. */
export function declaredSkillMetadata(
  markdown: string
): { name: string; description: string } | null {
  const match = /^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/.exec(markdown.replace(/^\uFEFF/, ''))
  if (!match) {
    return null
  }
  const { name, description } = parseYamlFrontmatter(match[1])
  return typeof name === 'string' &&
    name.trim() &&
    typeof description === 'string' &&
    description.trim()
    ? { name: ownRetainedString(name.trim()), description: ownRetainedString(description.trim()) }
    : null
}
