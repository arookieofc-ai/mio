import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import type React from 'react'
import { EditorContent } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { RichMarkdownToolbar } from '../commands/RichMarkdownToolbar'
import type { useRichMarkdownSearch } from '../search/useRichMarkdownSearch'
import { RichMarkdownSearchBar } from '../search/RichMarkdownSearchBar'
import { RichMarkdownSlashMenu } from '../commands/RichMarkdownSlashMenu'
import { RichMarkdownDocLinkMenu } from '../doc-links/RichMarkdownDocLinkMenu'
import { RichMarkdownEmojiMenu } from '../completion-popovers/RichMarkdownEmojiMenu'
import { RichMarkdownLinkBubble, type LinkBubbleState } from '../links/RichMarkdownLinkBubble'
import { MarkdownTableOfContentsPanel } from '../../markdown/navigation/MarkdownTableOfContentsPanel'
import { RichMarkdownAnnotationOverlay } from '../review/RichMarkdownAnnotationOverlay'
import { RichMarkdownReviewNoteLayer } from '../review/RichMarkdownReviewNoteLayer'
import { RichMarkdownReviewRailActions } from '../review/RichMarkdownReviewRailActions'
import { RichMarkdownTableControls } from '../tables/RichMarkdownTableControls'
import { RichMarkdownTableOfContentsCollapse } from '../viewport/RichMarkdownTableOfContentsCollapse'
import { RichMarkdownEditorShell } from './RichMarkdownEditorShell'
import type { DocLinkMenuRow, DocLinkMenuState } from '../doc-links/rich-markdown-commands'
import type {
  SlashCommand,
  SlashMenuState
} from '../commands/rich-markdown-slash-command-primitives'
import type { MarkdownTocItem } from '../../markdown/navigation/markdown-table-of-contents'
import type { NotesSendMenuScope } from '../../review-note-delivery/NotesSendMenu'
import type { MarkdownReviewNote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import type { RichMarkdownAnnotationTarget } from '../review/rich-markdown-review-annotations'
import type { RichMarkdownReviewNotePosition } from '../review/rich-markdown-review-note-layout'
import type { DiffComment } from '../../../../../../shared/file-review/diff-comment-types'
import { focusRichMarkdownEditorFromSearch } from '../search/rich-markdown-search-focus'

function shouldFocusEmptyEditorFromSurfaceClick(
  event: React.MouseEvent<HTMLDivElement>,
  editor: Editor | null
): boolean {
  if (!editor?.isEmpty || event.button !== 0) {
    return false
  }
  const target = event.target
  if (!(target instanceof Element)) {
    return false
  }
  return !target.closest('.rich-markdown-editor-shell button, .rich-markdown-editor-shell input')
}

type RichMarkdownEditorSurfaceProps = {
  editor: Editor | null
  editorFontZoomLevel: number
  rootElement: HTMLDivElement | null
  rootRef: (node: HTMLDivElement | null) => void
  onFocusLeave: (event: React.FocusEvent<HTMLDivElement>) => void
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  scrollContainerCallbackRef: (node: HTMLDivElement | null) => void
  headerSlot?: React.ReactNode
  reviewRailExpanded: boolean
  reviewRailVisible: boolean
  notePositions: RichMarkdownReviewNotePosition[]
  activeReviewCommentId: string | null
  attentionReviewCommentId: string | null
  copiedReviewNoteId: string | null
  markdownReviewContent: string
  commentOwner: DiffCommentOwner | null
  worktreeId: string
  filePath: string
  markdownComments: readonly DiffComment[]
  reviewRailOpen: boolean
  unsentMarkdownReviewScope: NotesSendMenuScope<MarkdownReviewNote>[]
  linkBubble: LinkBubbleState | null
  isEditingLink: boolean
  slashMenu: SlashMenuState | null
  filteredSlashCommands: SlashCommand[]
  selectedCommandIndex: number
  emojiMenu: { left: number; top: number } | null
  docLinkMenu: DocLinkMenuState | null
  docLinkRows: DocLinkMenuRow[]
  docLinkTotalMatches: number
  selectedDocLinkIndex: number
  annotationTarget: RichMarkdownAnnotationTarget | null
  annotationPopover: RichMarkdownAnnotationTarget | null
  markdownSourceLineOffset: number
  tableOfContentsItems: MarkdownTocItem[]
  showTableOfContents: boolean
  searchState: ReturnType<typeof useRichMarkdownSearch>['searchState']
  searchActions: {
    closeSearch: () => void
    moveToMatch: (direction: 1 | -1) => void
    replaceAllMatches: () => void
    replaceCurrentMatch: () => void
    setReplaceQuery: (query: string) => void
    setSearchQuery: (query: string) => void
    toggleMatchCase: () => void
    toggleReplaceMode: () => void
    toggleWholeWord: () => void
  }
  citationStatus: string
  linkBubbleOwnerId: string
  linkBubbleActions: {
    dismissLinkBubble: () => void
    handleLinkSave: (href: string) => void
    handleLinkRemove: () => void
    handleLinkEditCancel: () => void
    handleLinkCopy: () => void
    onBubblePointerEnter: React.PointerEventHandler<HTMLDivElement>
    onBubblePointerLeave: React.PointerEventHandler<HTMLDivElement>
    setIsEditingLink: (editing: boolean) => void
  }
  onToggleLink: () => void
  onImagePick: () => void
  onEmojiPick: (menu: SlashMenuState) => void
  onCloseEmojiMenu: () => void
  onCloseSlashMenu: () => void
  onCloseDocLinkMenu: () => void
  onOpenAnnotationPopover: () => void
  onCancelAnnotationPopover: () => void
  onSubmitAnnotation: (body: string) => Promise<void>
  onCopyReviewNotes: () => void
  onCopyReviewNote: (note: MarkdownReviewNote) => void
  onToggleReviewRail: () => void
  onReviewNotesDelivered: (notes: readonly MarkdownReviewNote[]) => void
  onReviewNoteSourceClick: (comment: DiffComment) => void
  onDeleteReviewComment: (commentId: string) => void
  onSubmitReviewCommentEdit: (commentId: string, body: string) => Promise<boolean>
  onReviewNoteContentResize: () => void
  onNavigateTableOfContentsItem: (id: string) => void
  onCloseTableOfContents?: () => void
}

export function RichMarkdownEditorSurface(
  props: RichMarkdownEditorSurfaceProps
): React.JSX.Element {
  const {
    editor,
    rootRef,
    scrollContainerRef,
    scrollContainerCallbackRef,
    reviewRailVisible,
    slashMenu,
    emojiMenu,
    searchState,
    searchActions,
    linkBubbleActions,
    onEmojiPick,
    onCloseTableOfContents
  } = props
  return (
    <div className="rich-markdown-editor-layout">
      <RichMarkdownTableOfContentsCollapse
        open={props.showTableOfContents}
        editor={editor}
        scrollContainerRef={scrollContainerRef}
      >
        <MarkdownTableOfContentsPanel
          items={props.tableOfContentsItems}
          onClose={onCloseTableOfContents ?? (() => {})}
          onNavigate={props.onNavigateTableOfContentsItem}
        />
      </RichMarkdownTableOfContentsCollapse>
      <RichMarkdownEditorShell
        editor={editor}
        editorFontZoomLevel={props.editorFontZoomLevel}
        rootRef={rootRef}
        onFocusLeave={props.onFocusLeave}
        scrollContainerRef={scrollContainerRef}
        reviewRailExpanded={props.reviewRailExpanded}
        annotationPopoverFrom={props.annotationPopover?.from}
      >
        <RichMarkdownToolbar
          editor={editor}
          onToggleLink={props.onToggleLink}
          onImagePick={props.onImagePick}
        />
        {props.headerSlot}
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollContainerCallbackRef}
            // Image layout must not anchor-scroll over the restored tab position.
            className="relative h-full overflow-auto scrollbar-editor [overflow-anchor:none]"
            onMouseDown={(event) => {
              focusRichMarkdownEditorFromSearch(event.nativeEvent, editor?.view ?? null)
              if (!shouldFocusEmptyEditorFromSurfaceClick(event, editor)) {
                return
              }
              // Blank notes have no native caret line box; still allow clicking empty document space to focus.
              event.preventDefault()
              editor?.commands.focus('start')
            }}
          >
            <EditorContent editor={editor} />
            <RichMarkdownTableControls editor={editor} scrollContainerRef={scrollContainerRef} />
            {reviewRailVisible && props.notePositions.length > 0 ? (
              <RichMarkdownReviewNoteLayer
                owner={props.commentOwner}
                positions={props.notePositions}
                activeCommentId={props.activeReviewCommentId}
                attentionCommentId={props.attentionReviewCommentId}
                copiedCommentId={props.copiedReviewNoteId}
                markdownReviewContent={props.markdownReviewContent}
                worktreeId={props.worktreeId}
                filePath={props.filePath}
                onCopyNote={props.onCopyReviewNote}
                onScrollSourceIntoView={props.onReviewNoteSourceClick}
                onDeleteComment={props.onDeleteReviewComment}
                onSubmitEdit={props.onSubmitReviewCommentEdit}
                onContentResize={props.onReviewNoteContentResize}
                onDelivered={props.onReviewNotesDelivered}
              />
            ) : null}
          </div>
          <RichMarkdownSearchBar
            activeMatchIndex={searchState.activeMatchIndex}
            isOpen={searchState.isSearchOpen}
            isReplaceMode={searchState.isReplaceMode}
            matchCase={searchState.matchCase}
            matchCount={searchState.matchCount}
            query={searchState.searchQuery}
            replaceQuery={searchState.replaceQuery}
            replaceDisabled={searchState.replaceDisabled}
            searchInputRef={searchState.searchInputRef}
            wholeWord={searchState.wholeWord}
            onClose={searchActions.closeSearch}
            onMoveToMatch={searchActions.moveToMatch}
            onQueryChange={searchActions.setSearchQuery}
            onReplaceAll={searchActions.replaceAllMatches}
            onReplaceCurrent={searchActions.replaceCurrentMatch}
            onReplaceQueryChange={searchActions.setReplaceQuery}
            onToggleMatchCase={searchActions.toggleMatchCase}
            onToggleReplaceMode={searchActions.toggleReplaceMode}
            onToggleWholeWord={searchActions.toggleWholeWord}
          />
        </div>
        {props.linkBubble ? (
          <RichMarkdownLinkBubble
            anchorElement={props.rootElement}
            linkBubble={props.linkBubble}
            isEditing={props.isEditingLink}
            onDismiss={linkBubbleActions.dismissLinkBubble}
            portalToDocument
            onSave={linkBubbleActions.handleLinkSave}
            onRemove={linkBubbleActions.handleLinkRemove}
            onEditStart={() => linkBubbleActions.setIsEditingLink(true)}
            onEditCancel={linkBubbleActions.handleLinkEditCancel}
            onCopy={linkBubbleActions.handleLinkCopy}
            onPointerEnter={linkBubbleActions.onBubblePointerEnter}
            onPointerLeave={linkBubbleActions.onBubblePointerLeave}
            ownerId={props.linkBubbleOwnerId}
          />
        ) : null}
        <span className="sr-only" role="status" aria-live="polite">
          {props.citationStatus}
        </span>
        {slashMenu ? (
          <RichMarkdownSlashMenu
            editor={editor}
            slashMenu={slashMenu}
            filteredCommands={props.filteredSlashCommands}
            selectedIndex={props.selectedCommandIndex}
            onImagePick={props.onImagePick}
            onEmojiPick={() => onEmojiPick(slashMenu)}
            onClose={props.onCloseSlashMenu}
          />
        ) : null}
        {emojiMenu ? (
          <RichMarkdownEmojiMenu
            editor={editor}
            anchorElement={props.rootElement}
            left={emojiMenu.left}
            top={emojiMenu.top}
            onClose={props.onCloseEmojiMenu}
          />
        ) : null}
        {props.docLinkMenu ? (
          <RichMarkdownDocLinkMenu
            editor={editor}
            menu={props.docLinkMenu}
            rows={props.docLinkRows}
            totalMatches={props.docLinkTotalMatches}
            selectedIndex={props.selectedDocLinkIndex}
            onClose={props.onCloseDocLinkMenu}
          />
        ) : null}
        <RichMarkdownAnnotationOverlay
          target={props.annotationTarget}
          popover={props.annotationPopover}
          markdownSourceLineOffset={props.markdownSourceLineOffset}
          onOpenPopover={props.onOpenAnnotationPopover}
          onCancelPopover={props.onCancelAnnotationPopover}
          onSubmit={props.onSubmitAnnotation}
        />
        <RichMarkdownReviewRailActions
          owner={props.commentOwner}
          worktreeId={props.worktreeId}
          filePath={props.filePath}
          notes={props.markdownComments}
          railOpen={props.reviewRailOpen}
          unsentScope={props.unsentMarkdownReviewScope}
          onToggleRail={props.onToggleReviewRail}
          onCopyNotes={props.onCopyReviewNotes}
          onDelivered={props.onReviewNotesDelivered}
        />
      </RichMarkdownEditorShell>
    </div>
  )
}
