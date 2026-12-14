import { closedEditorFileSnapshot } from './closed-editor-file-snapshot'
import { closedEditorTabOrder } from './recently-closed-editor-tabs'
import { closedEditorContent } from './closed-editor-content'
import { editorContentIsReferenced, editorPlacementIndex } from '../tabs/workspace-editor-files'
import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import { getRecentlyClosedTabPosition } from '../../tabs/recently-closed-tab-position'
import { pushRecentlyClosedTabKind } from '../../tabs/recently-closed-tabs'
import { notifyHostOfMirroredEditorClose } from '@/runtime/web-session-tabs-sync/closing/close-mirrored-editor-tab'
import { MAX_RECENT_CLOSED_EDITOR_TABS } from '../types/open-file'
import {
  deleteUntouchedUntitledFile,
  shouldDeleteUntouchedUntitledFile
} from '../tabs/untitled-file-cleanup'
import { mayShareEditorBackingFile } from '../file-ids/editor-file-ids'
import { isSameOwnedDocument } from '../file-ids/same-owned-editor-document'
import { isEditorTabContentType } from '../tabs/editor-tab-content-type'
import { closeFileTabsThroughLayoutOwner } from '../tabs/editor-tab-close-through-layout-owner'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../../shared/workspace-layout/layout-owner-switch'

export function createCloseFileAction(
  set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'closeFile'> {
  return {
    closeFile: (fileId, opts) => {
      // Why: capture untitled+dirty state before set() mutates the store, so cleanup of throwaway untitled files can decide after removal.
      const preClose = get().openFiles.find((f) => f.id === fileId)
      const state = get()
      const owners = editorPlacementIndex(state.unifiedTabsByWorktree).workspacesByEntityId.get(
        fileId
      )
      const placementId =
        opts?.placementWorkspaceId ??
        (preClose && owners?.has(preClose.worktreeId)
          ? preClose.worktreeId
          : state.activeWorktreeId && owners?.has(state.activeWorktreeId)
            ? state.activeWorktreeId
            : owners?.size === 1
              ? owners.values().next().value
              : preClose?.worktreeId)
      if (
        (opts?.placementWorkspaceId && owners?.size) ||
        (owners && [...owners].some((id) => id !== placementId))
      ) {
        const tabIds = (placementId ? (state.unifiedTabsByWorktree[placementId] ?? []) : [])
          .filter((tab) => tab.entityId === fileId && isEditorTabContentType(tab.contentType))
          .map((tab) => tab.id)
        state.closeUnifiedTabs(tabIds)
        return
      }
      if (!owners?.size && editorContentIsReferenced(state, fileId)) {
        return
      }
      // Why: stale same-owner records survive tab close; retain other owners and pending drafts.
      const fileIdsToClose = new Set(
        preClose
          ? get()
              .openFiles.filter(
                (file) =>
                  file.id === fileId ||
                  (preClose.mode === 'edit' &&
                    file.mode === 'edit' &&
                    preClose.readOnly !== true &&
                    file.readOnly !== true &&
                    isSameOwnedDocument(file, preClose) &&
                    !get().unifiedTabsByWorktree[file.worktreeId]?.some(
                      (tab) => tab.entityId === file.id && tab.isPinned
                    ) &&
                    ![
                      ...(editorPlacementIndex(
                        get().unifiedTabsByWorktree
                      ).workspacesByEntityId.get(file.id) ?? [])
                    ].some((id) => id !== placementId) &&
                    !file.isDirty &&
                    !(file.id in get().editorDrafts))
              )
              .map((file) => file.id)
          : [fileId]
      )
      const unifiedTabIdsToClose = [...fileIdsToClose].flatMap((id) => [
        ...(editorPlacementIndex(state.unifiedTabsByWorktree).tabIdsByEntityId.get(id) ?? [])
      ])
      const closedTabOrderIds = new Set([...fileIdsToClose, ...unifiedTabIdsToClose])
      const preCloseFiles = get().openFiles.filter((file) => fileIdsToClose.has(file.id))
      // Debounced isDirty can lag real edits; any editorDrafts entry also prevents empty-untitled cleanup.
      const hasDraft = fileId in get().editorDrafts
      const shouldDeleteFromDisk =
        preClose !== undefined &&
        shouldDeleteUntouchedUntitledFile(preClose, hasDraft) &&
        !get().openFiles.some(
          (file) => !fileIdsToClose.has(file.id) && mayShareEditorBackingFile(file, preClose)
        )

      // Notify mirrored host closes or its next snapshot reopens the tab.
      for (const file of preCloseFiles) {
        notifyHostOfMirroredEditorClose(get(), file.worktreeId, file.id)
      }

      // Switch point: the tab's place is read before main's frame drops the tab.
      const closedPosition =
        MIO_LAYOUT_OWNER_IS_MAIN && preClose
          ? getRecentlyClosedTabPosition(get(), placementId ?? preClose.worktreeId, fileId)
          : undefined
      const cleanUp = (): void => {
        set((s) => {
          // Switch point: the frame that dropped the tab may have dropped its record already.
          const closedFile =
            s.openFiles.find((f) => f.id === fileId) ??
            (MIO_LAYOUT_OWNER_IS_MAIN ? preClose : undefined)
          let nextRecentlyClosed = s.recentlyClosedEditorTabsByWorktree
          let nextRecentlyClosedKinds = s.recentlyClosedTabKindsByWorktree
          const wtRecent = placementId ?? closedFile?.worktreeId
          const worktreeId = wtRecent ?? s.activeWorktreeId
          // Exclude deleted empty placeholders, ephemeral previews and chat visuals from undo; they have no useful reopen target.
          if (
            closedFile &&
            wtRecent &&
            opts?.captureRecentlyClosed !== false &&
            !shouldDeleteFromDisk &&
            closedFile.mode !== 'markdown-preview'
          ) {
            const stack = s.recentlyClosedEditorTabsByWorktree[wtRecent] ?? []
            const position = MIO_LAYOUT_OWNER_IS_MAIN
              ? closedPosition
              : getRecentlyClosedTabPosition(s, wtRecent, fileId)
            nextRecentlyClosed = {
              ...s.recentlyClosedEditorTabsByWorktree,
              [wtRecent]: [closedEditorFileSnapshot(closedFile, position), ...stack].slice(
                0,
                MAX_RECENT_CLOSED_EDITOR_TABS
              )
            }
            nextRecentlyClosedKinds = pushRecentlyClosedTabKind(
              s.recentlyClosedTabKindsByWorktree,
              wtRecent,
              'editor'
            )
          }

          return {
            ...closedEditorContent(s, fileIdsToClose, preCloseFiles, wtRecent),
            ...closedEditorTabOrder(
              s,
              worktreeId ? new Map([[worktreeId, closedTabOrderIds]]) : new Map()
            ),
            recentlyClosedEditorTabsByWorktree: nextRecentlyClosed,
            recentlyClosedTabKindsByWorktree: nextRecentlyClosedKinds,
            editorBufferKeepRequest: opts?.keepEditorBuffer
          }
        })

        // Eagerly created empty untitled paths are bindable placeholders; delete them after close to avoid disk clutter.
        if (shouldDeleteFromDisk && preClose && typeof window !== 'undefined') {
          deleteUntouchedUntitledFile(get, preClose)
        }
      }

      // Switch point: the file's content goes once main's frame dropped its tabs; a refusal keeps both.
      if (MIO_LAYOUT_OWNER_IS_MAIN && unifiedTabIdsToClose.length > 0) {
        closeFileTabsThroughLayoutOwner(
          get,
          unifiedTabIdsToClose,
          { worktreeId: preClose?.worktreeId ?? '', fileId },
          cleanUp
        )
        return
      }
      cleanUp()

      // Why: route editor/diff closes through the unified close path (MRU + visual-neighbor fallback) so they match terminal/browser tab-close behavior.
      for (const unifiedTabId of unifiedTabIdsToClose) {
        get().closeUnifiedTab(unifiedTabId, { editorRetirementHandled: true })
      }
    }
  }
}
