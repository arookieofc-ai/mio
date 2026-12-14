import { escapeMarkdownLinkDestination } from './adf-media-destination'
import { renderAdfInline } from './adf-text-marks'
import { markdownTable } from 'markdown-table'
import { adfChildren, adfRecord, adfString, type AdfRecord } from './adf-nodes'

type MarkdownBlock = {
  kind: 'block' | 'list'
  text: string
}

export type JiraAdfMediaAttrs = {
  id?: string
  url?: string
  alt?: string
  type?: string
}

/** Returns markdown for a media node (usually `![alt](src)`), or null to fall back. */
export type JiraAdfMediaResolver = (attrs: JiraAdfMediaAttrs) => string | null

export type AdfToMarkdownOptions = {
  resolveMedia?: JiraAdfMediaResolver
}

const markdownBlock = (text: string): MarkdownBlock => ({ kind: 'block', text })

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

function headingLevel(value: unknown): number {
  return Math.min(Math.max(positiveInteger(value, 1), 1), 6)
}

export function escapeMarkdownAlt(text: string): string {
  return text.replace(/[[\]]/g, '')
}

function mediaAttrsFromRecord(record: AdfRecord): JiraAdfMediaAttrs {
  const attrs = adfRecord(record.attrs)
  return {
    id: adfString(attrs.id) || undefined,
    url: adfString(attrs.url) || undefined,
    alt: adfString(attrs.alt) || adfString(attrs.name) || undefined,
    type: adfString(attrs.type) || undefined
  }
}

export function unresolvedMediaPlaceholder(attrs: JiraAdfMediaAttrs): string {
  const label = escapeMarkdownAlt(attrs.alt?.trim() || 'Image')
  // Preserve a visible marker when media cannot be downloaded.
  return `*[${label}]*`
}

/** Collect media attributes in document order without rendering. */
export function collectAdfMediaAttrs(value: unknown): JiraAdfMediaAttrs[] {
  const collected: JiraAdfMediaAttrs[] = []

  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') {
      return
    }
    if (Array.isArray(node)) {
      for (const child of node) {
        walk(child)
      }
      return
    }
    const record = node as AdfRecord
    if (record.type === 'media' || record.type === 'mediaInline') {
      collected.push(mediaAttrsFromRecord(record))
    }
    walk(record.content)
  }

  walk(value)
  return collected
}

function renderMediaMarkdown(record: AdfRecord, options: AdfToMarkdownOptions | undefined): string {
  const attrs = mediaAttrsFromRecord(record)
  const resolved = options?.resolveMedia?.(attrs)
  if (resolved) {
    return resolved
  }
  if (attrs.url && /^https?:\/\//i.test(attrs.url)) {
    const safeUrl = escapeMarkdownLinkDestination(attrs.url)
    if (!safeUrl) {
      return unresolvedMediaPlaceholder(attrs)
    }
    return `![${escapeMarkdownAlt(attrs.alt?.trim() || 'Image')}](${safeUrl})`
  }
  return unresolvedMediaPlaceholder(attrs)
}

function renderInline(
  value: unknown,
  options?: AdfToMarkdownOptions,
  inTable = false,
  heading = false
): string {
  return renderAdfInline(
    adfChildren(value),
    (node) => renderMediaMarkdown(node, options),
    inTable,
    heading
  )
}

function joinBlocks(blocks: MarkdownBlock[]): string {
  return blocks
    .map((block) => block.text)
    .filter((text) => text.length > 0)
    .join('\n\n')
}

function renderBlocks(content: unknown, options?: AdfToMarkdownOptions): MarkdownBlock[] {
  return adfChildren(content)
    .map((node) => renderBlock(node, options))
    .filter((block) => block.text.length > 0)
}

function renderListItem(node: unknown, prefix: string, options?: AdfToMarkdownOptions): string {
  const blocks = renderBlocks(adfRecord(node).content, options)
  if (blocks.length === 0) {
    return prefix.trimEnd()
  }

  const lines: string[] = []
  const continuationIndent = ' '.repeat(prefix.length)
  blocks.forEach((block, blockIndex) => {
    let blockLines = block.text.split('\n')
    if (blockIndex === 0) {
      lines.push(`${prefix}${blockLines[0] ?? ''}`)
      blockLines = blockLines.slice(1)
    } else if (block.kind !== 'list' && !block.text.startsWith('```')) {
      lines.push('')
    }
    blockLines.forEach((line) => {
      lines.push(line ? `${continuationIndent}${line}` : '')
    })
  })

  return lines.join('\n')
}

function renderList(record: AdfRecord, ordered: boolean, options?: AdfToMarkdownOptions): string {
  const order = adfRecord(record.attrs).order
  const start =
    ordered && typeof order === 'number' && Number.isInteger(order) && order >= 0 ? order : 1
  return adfChildren(record.content)
    .map((item, index) => renderListItem(item, ordered ? `${start + index}. ` : '- ', options))
    .join('\n')
}

function renderCodeBlock(record: AdfRecord): MarkdownBlock {
  const text = adfChildren(record.content)
    .map((child) => adfString(adfRecord(child).text))
    .join('')
  let longest = 2
  for (const match of text.matchAll(/`+/g)) {
    longest = Math.max(longest, match[0].length)
  }
  const fence = '`'.repeat(longest + 1)
  const language = adfString(adfRecord(record.attrs).language).replace(/[\r\n`]/g, '')
  return markdownBlock(`${fence}${language}\n${text}\n${fence}`)
}

function escapeTablePipes(value: string): string {
  const result: string[] = []
  let slashes = 0
  for (const char of value) {
    if (char === '|' && slashes % 2 === 0) {
      result.push('\\')
    }
    result.push(char)
    slashes = char === '\\' ? slashes + 1 : 0
  }
  return result.join('')
}

function renderTable(record: AdfRecord, options?: AdfToMarkdownOptions): string | null {
  const rows: string[][] = []
  for (const rawRow of adfChildren(record.content)) {
    const cells: string[] = []
    for (const rawCell of adfChildren(adfRecord(rawRow).content)) {
      const cell = adfRecord(rawCell)
      const attrs = adfRecord(cell.attrs)
      const blocks = adfChildren(cell.content)
      if (
        positiveInteger(attrs.colspan, 1) !== 1 ||
        positiveInteger(attrs.rowspan, 1) !== 1 ||
        blocks.length !== 1 ||
        adfRecord(blocks[0]).type !== 'paragraph'
      ) {
        return null
      }
      const text = renderInline(adfRecord(blocks[0]).content, options, true)
      cells.push(escapeTablePipes(text))
    }
    if (cells.length) {
      rows.push(cells)
    }
  }
  return rows.length ? markdownTable(rows, { alignDelimiters: false }) : ''
}

function renderBlockquote(record: AdfRecord, options?: AdfToMarkdownOptions): MarkdownBlock {
  const text = joinBlocks(renderBlocks(record.content, options))
  return markdownBlock(
    text
      .split('\n')
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n')
  )
}

function renderBlock(node: unknown, options?: AdfToMarkdownOptions): MarkdownBlock {
  if (typeof node === 'string') {
    return markdownBlock(node)
  }
  if (Array.isArray(node)) {
    return markdownBlock(joinBlocks(renderBlocks(node, options)))
  }
  if (!node || typeof node !== 'object') {
    return markdownBlock('')
  }

  const record = node as AdfRecord
  const type = adfString(record.type)
  if (type === 'doc' || type === 'mediaSingle' || type === 'mediaGroup') {
    return markdownBlock(joinBlocks(renderBlocks(record.content, options)))
  }
  if (type === 'paragraph') {
    return markdownBlock(renderInline(record.content, options))
  }
  if (type === 'heading') {
    const prefix = '#'.repeat(headingLevel(adfRecord(record.attrs).level))
    return markdownBlock(
      `${prefix} ${renderInline(record.content, options, false, true).trim()}`.trim()
    )
  }
  if (type === 'bulletList' || type === 'orderedList') {
    return { kind: 'list', text: renderList(record, type === 'orderedList', options) }
  }
  if (type === 'listItem') {
    return { kind: 'list', text: renderListItem(record, '- ', options) }
  }
  if (type === 'codeBlock') {
    return renderCodeBlock(record)
  }
  if (type === 'blockquote') {
    return renderBlockquote(record, options)
  }
  if (type === 'expand' || type === 'nestedExpand') {
    const title = adfString(adfRecord(record.attrs).title).trim()
    return markdownBlock(
      joinBlocks([
        markdownBlock(
          title
            ? renderInline([{ type: 'text', text: title, marks: [{ type: 'strong' }] }], options)
            : ''
        ),
        ...renderBlocks(record.content, options)
      ])
    )
  }
  if (type === 'table') {
    const table = renderTable(record, options)
    if (table !== null) {
      return markdownBlock(table)
    }
  }
  if (type === 'rule') {
    return markdownBlock('---')
  }
  if (type === 'media' || type === 'mediaInline') {
    return markdownBlock(renderMediaMarkdown(record, options))
  }

  return markdownBlock(
    joinBlocks(renderBlocks(record.content, options)) || renderInline([record], options)
  )
}

export function adfToMarkdownText(value: unknown, options?: AdfToMarkdownOptions): string {
  if (typeof value === 'string') {
    return value
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }
  return renderBlock(value, options).text
}
