import { useCallback, useMemo, useRef } from 'react'
import { VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import { MarkdownPreviewSurface } from './MarkdownPreviewSurface'
import type { MarkdownPreviewProps } from '../render-tree/markdown-preview-types'
import { useMarkdownPreviewAnnotationRenderers } from '../review/use-markdown-preview-annotation-renderers'
import { MarkdownPreviewAnnotationContext } from '../review/markdown-preview-annotation-context'
import { useMarkdownPreviewComponents } from '../render-tree/use-markdown-preview-components'
import { MarkdownPreviewImageContext } from '../render-tree/MarkdownPreviewImage'
import { isMarkdownPreviewOpenModifier } from '../../markdown/link-routing/markdown-preview-links'
import { useMarkdownPreviewFoundation } from './use-markdown-preview-foundation'
import { useMarkdownPreviewReviewActions } from '../review/use-markdown-preview-review-actions'
import { exceedsMarkdownRichModeSizeLimit } from '../../markdown/render-mode/markdown-rich-size-limit'
import { useMarkdownPreviewDocument } from '../document-worker/use-markdown-preview-document'
import { useMarkdownPreviewDocumentSearch } from '../search/use-markdown-preview-document-search'
import type { VirtualMarkdownPreviewNavigation } from '../viewport/use-markdown-preview-navigation'
import { useMarkdownPreviewViewport } from '../viewport/use-markdown-preview-viewport'
import { readMarkdownPreviewChatSelection } from '../review/markdown-preview-chat-selection'
import { SelectionAddToChatPopover } from '../../../native-chat/selection-quotes/SelectionAddToChatPopover'
import { openAddToChatMenuAt } from '../../../native-chat/selection-quotes/add-to-chat-point-menu'
import { formatNativeChatQuote } from '../../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'

const EMPTY_MARKDOWN_DOCUMENTS: MarkdownDocument[] = []

export default function MarkdownPreview({
  content,
  filePath,
  sourceFileId = null,
  sourceWorktreeId = null,
  sourceRelativePath = null,
  sourceRuntimeEnvironmentId = undefined,
  scrollCacheKey,
  initialAnchor = null,
  showTableOfContents = false,
  onCloseTableOfContents,
  markdownDocuments = EMPTY_MARKDOWN_DOCUMENTS,
  onOpenDocument,
  markdownAnnotationsEnabled = false
}: MarkdownPreviewProps): React.JSX.Element {
  const incomingLargePreview = exceedsMarkdownRichModeSizeLimit(content)
  const largeNavigationRef = useRef<VirtualMarkdownPreviewNavigation | null>(null)
  const foundation = useMarkdownPreviewFoundation({
    content,
    filePath,
    sourceFileId,
    sourceWorktreeId,
    sourceRuntimeEnvironmentId,
    showTableOfContents,
    markdownDocuments,
    markdownAnnotationsEnabled,
    largePreview: incomingLargePreview
  })
  const { rootRef } = foundation
  const largePreview = exceedsMarkdownRichModeSizeLimit(foundation.renderedContent)
  const recordBeforeSwap = useCallback(() => {
    rootRef.current?.dispatchEvent(new Event(VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT))
  }, [rootRef])
  const documentState = useMarkdownPreviewDocument(
    foundation.renderedContent,
    largePreview,
    recordBeforeSwap
  )
  const annotationsEnabled = markdownAnnotationsEnabled && !documentState.refreshing
  const largeDocument = documentState.status === 'ready' ? documentState.document : null
  const largeClient = documentState.status === 'ready' ? documentState.client : null
  const documentSearch = useMarkdownPreviewDocumentSearch(largeClient, foundation, largePreview)
  const viewport = useMarkdownPreviewViewport({
    foundation,
    scrollCacheKey,
    initialAnchor,
    content,
    markdownAnnotationsEnabled: annotationsEnabled,
    largePreview,
    largeDocument,
    largeNavigationRef
  })
  const reviewActions = useMarkdownPreviewReviewActions({ foundation, viewport })
  const displayedContent =
    documentState.status === 'ready' ? documentState.content : foundation.renderedContent
  const annotationRenderers = useMarkdownPreviewAnnotationRenderers({
    foundation: { ...foundation, renderedContent: displayedContent },
    reviewActions,
    filePath,
    content: displayedContent,
    markdownAnnotationsEnabled
  })
  const components = useMarkdownPreviewComponents({
    foundation,
    viewport,
    filePath,
    onOpenDocument
  })
  const onImageModifierClick = useCallback(
    (event: React.MouseEvent<HTMLImageElement>, src?: string): boolean => {
      if (!isMarkdownPreviewOpenModifier(event, foundation.isMac)) {
        return false
      }
      if (!src || !foundation.sourceRoutingWorktreeId || !foundation.worktreeRoot) {
        return false
      }
      event.preventDefault()
      event.stopPropagation()
      void foundation.activateMarkdownLink(src, {
        sourceFilePath: filePath,
        worktreeId: foundation.sourceRoutingWorktreeId,
        worktreeRoot: foundation.worktreeRoot,
        runtimeEnvironmentId: foundation.resolvedSourceRuntimeEnvironmentId,
        sourceOwner: foundation.sourceOwner
      })
      return true
    },
    [foundation, filePath]
  )
  const imagePreviewContext = useMemo(
    () => ({
      imageContext: { filePath, runtimeContext: foundation.imageRuntimeContext },
      onModifierClick: onImageModifierClick
    }),
    [filePath, foundation.imageRuntimeContext, onImageModifierClick]
  )

  // The open file's own workspace and path, so folder workspaces get the action too.
  const chatWorktreeId = sourceWorktreeId
  const chatRelativePath = sourceRelativePath

  return (
    <MarkdownPreviewAnnotationContext value={annotationRenderers}>
      <MarkdownPreviewImageContext value={imagePreviewContext}>
        <MarkdownPreviewSurface
          largePreview={largePreview}
          documentState={documentState}
          documentSearch={documentSearch}
          largeNavigationRef={largeNavigationRef}
          scrollCacheKey={scrollCacheKey}
          foundation={foundation}
          viewport={viewport}
          reviewActions={reviewActions}
          components={components}
          filePath={filePath}
          showTableOfContents={showTableOfContents}
          onCloseTableOfContents={onCloseTableOfContents}
        />
        <SelectionAddToChatPopover
          rootRef={foundation.rootRef}
          enabled={chatWorktreeId !== null && chatRelativePath !== null}
          readQuotable={(root) =>
            chatRelativePath === null
              ? null
              : readMarkdownPreviewChatSelection(root, displayedContent, chatRelativePath)
          }
          onAdd={(text, button) =>
            chatWorktreeId &&
            openAddToChatMenuAt({
              worktreeId: chatWorktreeId,
              quote: formatNativeChatQuote(text),
              launchSource: 'native_chat',
              x: button.left,
              y: button.bottom
            })
          }
        />
      </MarkdownPreviewImageContext>
    </MarkdownPreviewAnnotationContext>
  )
}
