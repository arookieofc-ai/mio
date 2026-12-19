import type { ReactNode, RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { useRichMarkdownWidthToggle } from './use-rich-markdown-width-toggle'

export function RichMarkdownTableOfContentsCollapse({
  open,
  editor,
  scrollContainerRef,
  children
}: {
  open: boolean
  editor: Editor | null
  scrollContainerRef: RefObject<HTMLElement | null>
  children: ReactNode
}): React.JSX.Element | null {
  const collapseOpen = useRichMarkdownWidthToggle(open, editor, scrollContainerRef)
  return collapseOpen ? <>{children}</> : null
}
