import type { Root } from 'hast'
import { yieldToEventLoop } from '../../../../../../shared/concurrency/event-loop-yield'
import {
  refreshMapEntry,
  setBoundedMapEntry
} from '../../../../../../shared/collections/bounded-collection'
import { isClipboardTextByteLengthOverLimit } from '../../../../../../shared/clipboard/clipboard-text'
import { buildLocaleLowercaseIndex } from '../../../../../../shared/locale-lowercase-index'
import '../search/markdown-preview-search'
import {
  scanTextMatches,
  isTextSearchQueryTooLarge as isMarkdownPreviewSearchQueryTooLarge
} from '../../../../lib/text-search/text-match-ranges'
import {
  markdownPreviewBlockHasMath,
  parseMarkdownPreviewDocument,
  renderMarkdownPreviewBlock
} from './markdown-preview-document-tree'
import {
  countMarkdownPreviewNodes,
  getMarkdownPreviewTreeText,
  isMarkdownPreviewBlockTooLarge
} from '../render-tree/markdown-preview-tree-content'
import {
  LARGE_MARKDOWN_PREVIEW_MAX_BYTES,
  MARKDOWN_PREVIEW_VIEWPORT_MAX_NODES,
  MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS,
  MARKDOWN_PREVIEW_MAX_SEARCH_MATCHES,
  MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_BYTES,
  MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_NODES,
  type MarkdownPreviewRenderedBlock,
  type MarkdownPreviewDocumentMatch
} from './markdown-preview-document-types'

function collectTextNodes(node: Root | Root['children'][number], values: string[]): void {
  if (
    node.type === 'element' &&
    (node.tagName === 'math' ||
      node.tagName === 'svg' ||
      (node.tagName === 'code' &&
        node.properties.className?.toString().includes('language-mermaid')))
  ) {
    return
  }
  if (node.type === 'element' && node.tagName === 'code') {
    const text = getMarkdownPreviewTreeText(node, false)
    if (text.trim()) {
      values.push(text)
    }
    return
  }
  if (node.type === 'text') {
    if (node.value.trim()) {
      values.push(node.value)
    }
  } else if ('children' in node) {
    for (const child of node.children) {
      collectTextNodes(child, values)
    }
  }
}

export class MarkdownPreviewDocumentEngine {
  private tree: Root | null = null
  private readonly cache = new Map<number, { block: MarkdownPreviewRenderedBlock; count: number }>()
  private readonly searchText = new Map<number, string[]>()
  private searchTextBytes = 0
  private searchTextNodes = 0
  private searchIndexFailed = false
  private searchRevision = 0

  load(content: string) {
    this.searchRevision += 1
    this.tree = null
    this.cache.clear()
    this.searchText.clear()
    this.searchTextBytes = 0
    this.searchTextNodes = 0
    this.searchIndexFailed = false
    if (isClipboardTextByteLengthOverLimit(content, LARGE_MARKDOWN_PREVIEW_MAX_BYTES)) {
      throw new Error('Document exceeds the preview size limit.')
    }
    const { tree, document } = parseMarkdownPreviewDocument(content)
    this.tree = tree
    return document
  }

  private render(index: number) {
    const existing = refreshMapEntry(this.cache, index)
    if (existing) {
      return existing
    }
    const block = this.compile(index)
    const count = countMarkdownPreviewNodes(block.tree, MARKDOWN_PREVIEW_VIEWPORT_MAX_NODES)
    const entry = { block, count }
    setBoundedMapEntry(this.cache, index, entry, 64)
    return entry
  }

  private compile(index: number): MarkdownPreviewRenderedBlock {
    const node = this.tree?.children[index]
    if (!node) {
      throw new Error('Invalid preview block.')
    }
    const block = renderMarkdownPreviewBlock(node, index)
    if (block.oversized) {
      block.tree = { type: 'root', children: [] }
    }
    return block
  }

  private searchableText(index: number): string[] {
    const existing = this.searchText.get(index)
    if (existing) {
      return existing
    }
    const values: string[] = []
    // Searching must not evict or reorder the viewport's rendered-block cache.
    const source = this.tree?.children[index]
    if (!source) {
      throw new Error('Invalid preview block.')
    }
    if (!isMarkdownPreviewBlockTooLarge(source)) {
      collectTextNodes(
        markdownPreviewBlockHasMath(source)
          ? (this.cache.get(index)?.block ?? this.compile(index)).tree
          : source,
        values
      )
    }
    const normalizedValues = values.map((value) => buildLocaleLowercaseIndex(value).text)
    const bytes = normalizedValues.reduce((total, value) => total + value.length * 2, 0)
    if (
      this.searchTextBytes + bytes > MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_BYTES ||
      this.searchTextNodes + values.length > MARKDOWN_PREVIEW_SEARCH_TEXT_MAX_NODES
    ) {
      this.searchIndexFailed = true
      throw new Error('Document exceeds the preview search limit.')
    }
    this.searchText.set(index, normalizedValues)
    this.searchTextBytes += bytes
    this.searchTextNodes += values.length
    return normalizedValues
  }

  cancelSearch(): void {
    this.searchRevision += 1
  }

  blocks(indices: number[]): MarkdownPreviewRenderedBlock[] {
    if (
      indices.length > MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS ||
      indices.some(
        (index) =>
          !Number.isInteger(index) || index < 0 || index >= (this.tree?.children.length ?? 0)
      )
    ) {
      throw new Error('Invalid preview viewport.')
    }
    let remaining = MARKDOWN_PREVIEW_VIEWPORT_MAX_NODES
    return [...new Set(indices)].map((index) => {
      const { block, count } = this.render(index)
      if (count > remaining) {
        return { index, tree: { type: 'root' as const, children: [] }, oversized: true }
      }
      remaining -= count
      return block
    })
  }

  async search(
    query: string
  ): Promise<{ matches: MarkdownPreviewDocumentMatch[]; truncated: boolean } | null> {
    const revision = ++this.searchRevision
    const matches: MarkdownPreviewDocumentMatch[] = []
    if (!query || isMarkdownPreviewSearchQueryTooLarge(query)) {
      return { matches, truncated: false }
    }
    if (this.searchIndexFailed) {
      throw new Error('Document exceeds the preview search limit.')
    }
    const normalizedQuery = buildLocaleLowercaseIndex(query).text
    for (let blockIndex = 0; blockIndex < (this.tree?.children.length ?? 0); blockIndex += 1) {
      if (revision !== this.searchRevision) {
        return null
      }
      const values = this.searchableText(blockIndex)
      let occurrence = 0
      for (const value of values) {
        const remainingMatches = MARKDOWN_PREVIEW_MAX_SEARCH_MATCHES - matches.length
        const count = scanTextMatches(value, normalizedQuery, undefined, remainingMatches + 1)
        for (let match = 0; match < Math.min(count, remainingMatches); match += 1) {
          matches.push({ block: blockIndex, occurrence: occurrence++ })
        }
        if (count > remainingMatches) {
          return { matches, truncated: true }
        }
      }
      if (blockIndex % 16 === 15) {
        await yieldToEventLoop()
      }
    }
    return revision === this.searchRevision ? { matches, truncated: false } : null
  }
}
