import { useRef } from 'react'
import { useMountedEffect } from '../../../hooks/use-mounted-ref'
import { translate } from '../../../i18n/mobile-i18n'
import type { MobileDiffReviewQueueItem } from '../diff-state/mobile-diff-review-queue'
import type { ReviewSheet, ReviewSheetIntents } from './mobile-diff-review-sheets'
import type { MobileReviewTerminalTab } from '../terminal-delivery/review-terminal-reply-schema'
import type { MobileDiffReviewNoteDraft } from '../review-notes/use-mobile-diff-review-note-draft'
import { sourceFileDiffOpenRun } from '../../../files/session-documents/mobile-source-file-open-operations'
import { selectOpenedSessionDiff } from '../diff-state/select-opened-session-diff'
import { refusedRpcMessageOrFallback } from '../../../transport/rpc/rpc-refusal-message'
import { useMobileDiffReviewCommentActions } from '../review-notes/use-mobile-diff-review-comment-actions'
import { useMobileDiffReviewGitActions } from './use-mobile-diff-review-git-actions'
import { useMobileDiffReviewSendActions } from './use-mobile-diff-review-send-actions'
import { useMobileDiffReviewRangeNote } from '../review-notes/use-mobile-diff-review-range-note'
import { connectionRetryAction } from '../../../transport/connection/connection-retry-action'

type InteractionInput = Omit<
  Parameters<typeof useMobileDiffReviewCommentActions>[0],
  'navigationRef' | 'noteDraft' | 'sheets'
> &
  Parameters<typeof useMobileDiffReviewGitActions>[0] & {
    hostCapabilities: readonly string[]
    hostId: string
    /** Keeps a file open by key, through the reload that follows a mutation. */
    selectKey: (key: string) => void
    moveSelection: (direction: 'next' | 'previous') => void
    noteDraft: MobileDiffReviewNoteDraft
    sheets: ReviewSheetIntents
    onOpenSession: () => void
    onReconnect: ((hostId: string) => void | Promise<void>) | null
  }

export function useMobileDiffReviewInteractions(input: InteractionInput) {
  const {
    client,
    connState,
    hostId,
    worktreeId,
    currentItem,
    filteredQueue,
    currentIndex,
    selectKey,
    moveSelection,
    setActionError,
    setBusyAction,
    sheets,
    loadReviewData,
    onOpenSession,
    onReconnect
  } = input

  // Bumped by every file the reader picks, so a slow save or stage never overrides a newer pick.
  const navigationRef = useRef(0)
  // Open in session waits for the desktop's tab; leaving first must not replace the route the user went to.
  const mountedRef = useRef(true)
  useMountedEffect(mountedRef)

  const {
    clearSavedNote,
    closeComposer,
    deleteComment,
    markReviewed,
    openComposer,
    openEditComposer,
    openNewNoteSheet,
    saveCommentsAndReviewState,
    saveComposer,
    toggleItemViewed
  } = useMobileDiffReviewCommentActions({ ...input, navigationRef })

  const noteActions = { ...input, saveCommentsAndReviewState }
  const saveRangeNote = useMobileDiffReviewRangeNote(noteActions)
  const { runGitMutation } = useMobileDiffReviewGitActions(input)
  const {
    clearSentNotes,
    copyNotes,
    createTerminalAndSend,
    loadTerminals,
    openSendSheet,
    sendNoteNow,
    sendPromptToTerminal
  } = useMobileDiffReviewSendActions(noteActions)

  return {
    clearSavedNote,
    clearSentNotes,
    closeComposer,
    copyNotes,
    createTerminalAndSend,
    deleteComment,
    markReviewed,
    selectItem: (item: MobileDiffReviewQueueItem) => {
      navigationRef.current += 1
      selectKey(item.key)
    },
    moveFile: (direction: 'next' | 'previous') => {
      navigationRef.current += 1
      moveSelection(direction)
    },
    openComposer,
    openEditComposer,
    openNewNoteSheet,
    openInSession: async () => {
      // Only working-tree files have a desktop diff tab.
      if (
        !client ||
        !currentItem ||
        (currentItem.scope !== 'unstaged' && currentItem.scope !== 'staged')
      ) {
        return
      }
      const target = {
        worktreeId,
        relativePath: currentItem.filePath,
        staged: currentItem.scope === 'staged'
      }
      setBusyAction('open-in-session')
      try {
        const response = await sourceFileDiffOpenRun.request(client, {
          worktree: `id:${worktreeId}`,
          relativePath: target.relativePath,
          staged: target.staged
        })
        try {
          sourceFileDiffOpenRun.interpret(response)
        } catch (error) {
          setActionError(
            refusedRpcMessageOrFallback(
              error,
              translate('session.useDiffReviewInteractions.openFailed', 'Unable to open in session')
            )
          )
          return
        }
        const isCurrent = () => mountedRef.current
        try {
          await selectOpenedSessionDiff(client, target, isCurrent)
        } catch (error) {
          if (isCurrent()) {
            setActionError(
              refusedRpcMessageOrFallback(
                error,
                translate(
                  'session.useDiffReviewInteractions.selectFailed',
                  'Unable to select the opened diff in session. Try again.'
                )
              )
            )
          }
          return
        }
        if (isCurrent()) {
          onOpenSession()
        }
      } finally {
        setBusyAction(null)
      }
    },
    openSendSheet,
    retryAction: connectionRetryAction({
      hostId,
      needsReconnect: connState !== 'connected',
      forceReconnect: onReconnect,
      reload: () => void loadReviewData()
    }),
    runGitMutation,
    saveComposer,
    sendPromptToTerminal,
    loadTerminals,
    // The sheet's own lines and the terminals it already listed; the draft clears once the note is saved.
    sendRange: async (
      sheet: Extract<ReviewSheet, { kind: 'range' }>,
      terminals?: readonly MobileReviewTerminalTab[]
    ): Promise<{ ok: true } | { ok: false; error: string | null }> => {
      const saved = await saveRangeNote(sheet)
      if (!('comment' in saved)) {
        return { ok: false, error: saved.error }
      }
      clearSavedNote(saved.comment.body)
      sheets.closeSheet('range', sheet)
      await sendNoteNow(saved.comment, terminals)
      return { ok: true }
    },
    // Staging drops the file from the uncommitted queue; land on the file after it, wrapping from the last.
    stageAndOpenNext: async () => {
      if (!currentItem?.canStage) {
        return
      }
      const nextItem =
        filteredQueue.length > 1 ? filteredQueue[(currentIndex + 1) % filteredQueue.length] : null
      const navigation = navigationRef.current
      const staged = await runGitMutation('git.stage', currentItem)
      if (staged && nextItem && navigation === navigationRef.current) {
        selectKey(nextItem.key)
      }
    },
    toggleItemViewed
  }
}
