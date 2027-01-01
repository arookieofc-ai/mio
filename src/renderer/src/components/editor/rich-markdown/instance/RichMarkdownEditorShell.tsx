import type React from 'react'
import type { Editor } from '@tiptap/react'
import { useRichMarkdownWidthToggle } from '../viewport/use-rich-markdown-width-toggle'

/** Owns the review rail's lagged width state, so applying it re-renders only this shell. */
export function RichMarkdownEditorShell(props: {
  editor: Editor | null
  editorFontZoomLevel: number
  rootRef: (node: HTMLDivElement | null) => void
  onFocusLeave: (event: React.FocusEvent<HTMLDivElement>) => void
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  reviewRailExpanded: boolean
  annotationPopoverFrom: number | undefined
  children: React.ReactNode
}): React.JSX.Element {
  const { rootRef, scrollContainerRef } = props
  // Why: a new draft holds its selection instead, beside the popover that keeps its opening top.
  const railExpanded = useRichMarkdownWidthToggle(
    props.reviewRailExpanded,
    props.editor,
    scrollContainerRef,
    props.annotationPopoverFrom
  )
  const style: React.CSSProperties & { '--editor-font-zoom-level': number } = {
    '--editor-font-zoom-level': props.editorFontZoomLevel
  }
  return (
    <div
      ref={rootRef}
      onBlur={props.onFocusLeave}
      className={`rich-markdown-editor-shell ${
        railExpanded ? 'has-rich-markdown-review-notes' : ''
      }`.trim()}
      style={style}
    >
      {props.children}
    </div>
  )
}
