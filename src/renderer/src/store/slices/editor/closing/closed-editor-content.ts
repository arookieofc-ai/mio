import type { AppState } from '../../../types'
import { omitRecordKeys } from '../../worktrees/teardown/record-key-omission'
import { findAdjacentOpenFileId } from '../tabs/editor-tab-close-target'
import { unifiedTabsKeepWorktreeSelected } from '../tabs/unified-tabs-keep-worktree-selected'
import { workspaceEditorFiles } from '../tabs/workspace-editor-files'
import { removeMarkdownVisibilityKeys } from '../tabs/workspace-editor-item'
import type { OpenFile } from '../types/open-file'

export function closedEditorContent(
  state: AppState,
  ids: ReadonlySet<string>,
  closing: readonly OpenFile[],
  workspaceId: string | undefined
): Partial<AppState> {
  const openFiles = state.openFiles.filter((file) => !ids.has(file.id))
  const visibility = new Set(ids)
  for (const file of closing) {
    if (file.markdownPreviewSourceFileId) {
      visibility.add(file.markdownPreviewSourceFileId)
    }
  }
  for (const file of openFiles) {
    visibility.delete(file.id)
    if (file.markdownPreviewSourceFileId) {
      visibility.delete(file.markdownPreviewSourceFileId)
    }
  }
  const hidden = [...visibility]
  const activeWorkspace = state.activeWorktreeId
  const selectionWorkspace = workspaceId ?? activeWorkspace
  const previousSelection = workspaceId && state.activeFileIdByWorktree[workspaceId]
  const closesActive = state.activeFileId && ids.has(state.activeFileId)
  const closesRemembered = previousSelection && ids.has(previousSelection)
  const activeFileIdByWorktree = { ...state.activeFileIdByWorktree }
  let activeFileId = state.activeFileId
  if (closesActive || closesRemembered) {
    const files = selectionWorkspace
      ? workspaceEditorFiles(state.openFiles, state.unifiedTabsByWorktree[selectionWorkspace])
      : state.openFiles
    if (closesActive) {
      activeFileId = findAdjacentOpenFileId(files, ids, state.activeFileId)
    }
    if (workspaceId) {
      activeFileIdByWorktree[workspaceId] = closesRemembered
        ? findAdjacentOpenFileId(files, ids, previousSelection)
        : activeFileId
    }
  }

  const remaining = activeWorkspace
    ? workspaceEditorFiles(openFiles, state.unifiedTabsByWorktree[activeWorkspace])
    : openFiles
  const browsers = activeWorkspace ? (state.browserTabsByWorktree[activeWorkspace] ?? []) : []
  const terminals = activeWorkspace ? (state.tabsByWorktree[activeWorkspace] ?? []) : []
  const background =
    activeWorkspace !== null && workspaceId !== undefined && workspaceId !== activeWorkspace
  const fallback = browsers.length > 0 ? 'browser' : 'terminal'
  const replaceSurface = remaining.length === 0 && !background
  const activeTabTypeByWorktree = { ...state.activeTabTypeByWorktree }
  if (activeWorkspace && replaceSurface) {
    activeTabTypeByWorktree[activeWorkspace] = fallback
  }
  const deactivate =
    activeWorkspace !== null &&
    replaceSurface &&
    browsers.length === 0 &&
    terminals.length === 0 &&
    !unifiedTabsKeepWorktreeSelected(state.unifiedTabsByWorktree?.[activeWorkspace], ids)

  return {
    openFiles,
    editorDrafts: omitRecordKeys(state.editorDrafts, ids),
    editorCursorLine: omitRecordKeys(state.editorCursorLine, ids),
    markdownViewMode: omitRecordKeys(state.markdownViewMode, ids),
    markdownRichModeSizeOverride: omitRecordKeys(state.markdownRichModeSizeOverride, ids),
    editorViewMode: omitRecordKeys(state.editorViewMode, ids),
    markdownFrontmatterVisible: removeMarkdownVisibilityKeys(
      state.markdownFrontmatterVisible,
      hidden
    ),
    markdownTableOfContentsVisible: removeMarkdownVisibilityKeys(
      state.markdownTableOfContentsVisible,
      hidden
    ),
    activeFileId,
    activeFileIdByWorktree,
    activeWorktreeId: deactivate ? null : activeWorkspace,
    activeBrowserTabId: deactivate
      ? null
      : activeWorkspace && remaining.length === 0 && browsers.length > 0
        ? (state.activeBrowserTabIdByWorktree[activeWorkspace] ?? browsers[0]?.id ?? null)
        : state.activeBrowserTabId,
    activeTabType: replaceSurface ? fallback : state.activeTabType,
    activeTabTypeByWorktree,
    pendingEditorReveal: null,
    pendingEditorFocusRequest:
      state.pendingEditorFocusRequest && ids.has(state.pendingEditorFocusRequest.fileId)
        ? null
        : state.pendingEditorFocusRequest
  }
}
