import remarkCjkFriendly from 'remark-cjk-friendly/parseOnly'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { default as MarkdownHeadingSlugger } from 'github-slugger'
import { normalizeMarkdownTocTitle, stripInlineMarkdownForToc } from './markdown-toc-text'
import {
  createMarkdownTocTree,
  isMarkdownTocLevel,
  type MarkdownTocItem
} from './markdown-toc-tree'

export { normalizeMarkdownTocTitle, stripInlineMarkdownForToc }

export type { MarkdownTocLevel, MarkdownTocItem } from './markdown-toc-tree'

type MarkdownAstNode = {
  alt?: string | null
  children?: MarkdownAstNode[]
  depth?: number
  type?: string
  value?: string
}

// Keep the heading-only mdast-util-to-string@4.0.0 behavior locally to avoid the broader dependency.
function markdownAstNodeToText(node: MarkdownAstNode): string {
  if (typeof node.value === 'string') {
    return node.value
  }
  if (typeof node.alt === 'string') {
    return node.alt
  }
  return (node.children ?? []).map(markdownAstNodeToText).join('')
}

export function buildMarkdownTableOfContents(markdown: string): MarkdownTocItem[] {
  const slugger = new MarkdownHeadingSlugger()
  const { items, append } = createMarkdownTocTree()

  // Use the parser so TOC headings match rendered setext/GFM/entity behavior.
  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkCjkFriendly)
    .use(remarkFrontmatter, ['yaml', 'toml'])
    .parse(markdown)

  function visit(node: MarkdownAstNode): void {
    if (
      node.type === 'heading' &&
      typeof node.depth === 'number' &&
      isMarkdownTocLevel(node.depth)
    ) {
      const title = normalizeMarkdownTocTitle(markdownAstNodeToText(node))
      if (title) {
        append({
          children: [],
          id: slugger.slug(title),
          level: node.depth,
          title
        })
      }
    }
    for (const child of node.children ?? []) {
      visit(child)
    }
  }

  visit(tree)

  return items
}
