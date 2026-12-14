import { closedEditorTabOrder } from '../closing/recently-closed-editor-tabs'
import { closedEditorContent } from '../closing/closed-editor-content'
import { closedEditorFileSnapshot } from '../closing/closed-editor-file-snapshot'
import { groupedBy } from '../../../../../../shared/collections/grouped-by'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../../shared/workspace-layout/layout-owner-switch'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AppState } from '../../../types'
import type { EditorSet, EditorGet } from '../types/editor-set-get'
import {
  createRecentlyClosedTabPositionIndex,
  sequentialClosePositions
} from '../../tabs/recently-closed-tab-position'
import { pushRecentlyClosedTabKind } from '../../tabs/recently-closed-tabs'
import { MAX_RECENT_CLOSED_EDITOR_TABS } from '../types/open-file'
import { isEditorTabContentType } from './editor-tab-content-type'
import { mirroredEditorCloseNotifier } from '@/runtime/web-session-tabs-sync/closing/close-mirrored-editor-tab'
import {
  editorContentIsReferenced,
  editorPlacementIndex,
  openFileIndex
} from './workspace-editor-files'

/** Capture placements before their groups disappear; a bulk close publishes history once. */
export function editorTabsRetirement(
  set: EditorSet,
  get: EditorGet,
  before: AppState,
  tabs: readonly Tab[],
  order: 'snapshot' | 'sequential' = 'snapshot'
) {
  const positions = new Map<string, ReturnType<typeof createRecentlyClosedTabPositionIndex>>()
  const views = tabs.flatMap((tab) => {
    const file = isEditorTabContentType(tab.contentType)
      ? openFileIndex(before.openFiles).get(tab.entityId)
      : undefined
    if (!file) {
      return []
    }
    let index = positions.get(tab.worktreeId)
    if (!index) {
      index =
        order === 'sequential'
          ? sequentialClosePositions(before, tab.worktreeId, tabs, MAX_RECENT_CLOSED_EDITOR_TABS)
          : createRecentlyClosedTabPositionIndex(before, tab.worktreeId)
      positions.set(tab.worktreeId, index)
    }
    return [{ tab, file, index }]
  })
  return () => {
    if (views.length === 0) {
      return
    }
    const current = get()
    const placements = editorPlacementIndex(current.unifiedTabsByWorktree)
    const closed = views.filter(({ tab }) => !placements.workspaceByTabId.has(tab.id))
    if (closed.length === 0) {
      return
    }
    set((state) => {
      const captured = groupedBy(
        closed.filter(
          ({ file }) =>
            file.mode !== 'markdown-preview' &&
            !(file.isUntitled && !file.isDirty && !before.editorDrafts[file.id])
        ),
        ({ tab }) => tab.worktreeId
      )
      const history = captured.size
        ? { ...state.recentlyClosedEditorTabsByWorktree }
        : state.recentlyClosedEditorTabsByWorktree
      let kinds = state.recentlyClosedTabKindsByWorktree
      for (const [workspaceId, items] of captured) {
        const snapshots = items
          .slice(-MAX_RECENT_CLOSED_EDITOR_TABS)
          .toReversed()
          .map(({ tab, file, index }) =>
            closedEditorFileSnapshot(file, index.positionFor(file.id, tab.id))
          )
        history[workspaceId] = [...snapshots, ...(history[workspaceId] ?? [])].slice(
          0,
          MAX_RECENT_CLOSED_EDITOR_TABS
        )
        kinds = pushRecentlyClosedTabKind(kinds, workspaceId, 'editor', items.length)
      }
      const closedIdsByWorkspace = new Map<string, Set<string>>()
      for (const { tab } of closed) {
        const ids = closedIdsByWorkspace.get(tab.worktreeId) ?? new Set<string>()
        ids.add(tab.id)
        if (!placements.workspacesByEntityId.get(tab.entityId)?.has(tab.worktreeId)) {
          ids.add(tab.entityId)
        }
        closedIdsByWorkspace.set(tab.worktreeId, ids)
      }
      return {
        recentlyClosedEditorTabsByWorktree: history,
        recentlyClosedTabKindsByWorktree: kinds,
        ...closedEditorTabOrder(state, closedIdsByWorkspace)
      }
    })
    // The tabs already left the strip, so closeFile can no longer name the host's tabs. The last view
    // of a file dirty when the close began (Save with only the host's draft) keeps its host tab.
    const notifyClose = mirroredEditorCloseNotifier(before, closed.length)
    for (const { file, tab } of closed) {
      if (!file.isDirty || placements.workspacesByEntityId.get(tab.entityId)?.has(tab.worktreeId)) {
        notifyClose(tab.worktreeId, file.id, tab.id)
      }
    }
    const released = new Map(closed.map(({ file, tab }) => [file.id, tab.worktreeId]))
    if (releaseIndependentFiles(set, get, released)) {
      return
    }
    for (const [id, workspaceId] of released) {
      releaseUnreferencedEditorContent(get, id, workspaceId)
    }
  }
}

export function canReleaseEditorFilesTogether(state: AppState, ids: ReadonlySet<string>): boolean {
  const files = openFileIndex(state.openFiles)
  if (ids.size < 2 || files.size !== state.openFiles.length) {
    return false
  }
  const paths = new Set<string>()
  for (const id of ids) {
    const file = files.get(id)
    if (
      !file ||
      file.isUntitled ||
      file.isDirty ||
      id in state.editorDrafts ||
      file.mirroredFromRuntimeSession ||
      paths.has(file.filePath)
    ) {
      return false
    }
    paths.add(file.filePath)
  }
  return !state.openFiles.some((file) => !ids.has(file.id) && paths.has(file.filePath))
}

function releaseIndependentFiles(
  set: EditorSet,
  get: EditorGet,
  released: ReadonlyMap<string, string>
): boolean {
  if (MIO_LAYOUT_OWNER_IS_MAIN || released.size < 2) {
    return false
  }
  const state = get()
  const files = openFileIndex(state.openFiles)
  const workspaceId = released.values().next().value
  if (!workspaceId) {
    return false
  }
  const ids = new Set<string>()
  for (const [id, placement] of released) {
    const file = files.get(id)
    if (!file || editorContentIsReferenced(state, id)) {
      continue
    }
    if (workspaceId !== placement) {
      return false
    }
    ids.add(id)
  }
  if (!canReleaseEditorFilesTogether(state, ids)) {
    return false
  }
  if (
    state.unifiedTabsByWorktree[workspaceId]?.some(
      (tab) => ids.has(tab.id) || ids.has(tab.entityId)
    )
  ) {
    return false
  }
  const closing = state.openFiles.filter((file) => ids.has(file.id))
  set({
    ...closedEditorContent(state, ids, closing, workspaceId),
    editorBufferKeepRequest: undefined
  })
  return true
}

export function editorTabRetirement(set: EditorSet, get: EditorGet, before: AppState, tab: Tab) {
  return editorTabsRetirement(set, get, before, [tab])
}

export function releaseUnreferencedEditorContent(
  get: EditorGet,
  entityId: string,
  placementWorkspaceId?: string
): void {
  const state = get()
  if (openFileIndex(state.openFiles).has(entityId) && !editorContentIsReferenced(state, entityId)) {
    state.closeFile(entityId, { captureRecentlyClosed: false, placementWorkspaceId })
  }
}
