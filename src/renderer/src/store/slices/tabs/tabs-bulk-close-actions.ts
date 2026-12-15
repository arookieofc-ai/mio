import {
  afterPendingTabs,
  isPendingTab,
  isTabClosePending
} from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { buildByIdIndex } from '../../../../../shared/collections/first-row-by-id-index'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../shared/workspace-layout/layout-owner-switch'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { hasEditorFlushHandler } from '@/components/editor/save/flush/editor-pending-flush'
import { isLastEditorBufferView } from '../editor/buffers/editor-buffer-views'
import {
  canReleaseEditorFilesTogether,
  editorTabsRetirement
} from '../editor/tabs/editor-tab-retirement'
import {
  editorContentIsReferenced,
  editorPlacementIndex,
  editorTabWorkspace,
  openFileIndex
} from '../editor/tabs/workspace-editor-files'
import type { TabsSlice, TabsSliceGet, TabsSliceSet } from './tabs-slice-contract'
import { findGroupForTab, findTabAndWorktree } from './tab-group-state'
import { closeEditorBatch, closeRetiringTabs } from './close-retiring-tabs'

export function createTabsBulkCloseActions(
  set: TabsSliceSet,
  get: TabsSliceGet
): Pick<
  TabsSlice,
  | 'tryCloseCleanEditorTabs'
  | 'closeUnifiedTabs'
  | 'closeOtherTabs'
  | 'closeTabsToRight'
  | 'closeTabsToLeft'
> {
  function closeTabsOnSide(tabId: string, side: 'left' | 'right'): string[] {
    const state = get()
    const found = findTabAndWorktree(state.unifiedTabsByWorktree, tabId)
    if (!found) {
      return []
    }
    const { tab, worktreeId } = found
    const group = findGroupForTab(state.groupsByWorktree, worktreeId, tab.groupId)
    if (!group) {
      return []
    }
    const index = group.tabOrder.indexOf(tabId)
    if (index === -1) {
      return []
    }
    const ids = side === 'left' ? group.tabOrder.slice(0, index) : group.tabOrder.slice(index + 1)
    const byId = buildByIdIndex(state.unifiedTabsByWorktree[worktreeId] ?? [])
    const closableIds = ids.filter((id) => !byId.get(id)?.isPinned)
    get().closeUnifiedTabs(closableIds)
    return closableIds
  }

  return {
    tryCloseCleanEditorTabs: (worktreeId, tabIds) => {
      if (MIO_LAYOUT_OWNER_IS_MAIN || tabIds.length < 3) {
        return false
      }
      const before = get()
      const { tabById } = editorPlacementIndex(before.unifiedTabsByWorktree)
      const files = openFileIndex(before.openFiles)
      const tabs: Tab[] = []
      const ids = new Set<string>()
      for (const id of tabIds) {
        const tab = tabById.get(id)
        if (
          !tab ||
          tab.worktreeId !== worktreeId ||
          tab.contentType !== 'editor' ||
          tab.isPinned ||
          isPendingTab(id) ||
          (tabs.length > 0 && tabs[0].groupId !== tab.groupId)
        ) {
          return false
        }
        const file = files.get(tab.entityId)
        if (
          file?.mode !== 'edit' ||
          file.isPreview ||
          file.readOnly ||
          editorContentIsReferenced(before, file.id, id) ||
          !isLastEditorBufferView(before, file.id) ||
          hasEditorFlushHandler(before, file.id)
        ) {
          return false
        }
        tabs.push(tab)
        ids.add(file.id)
      }
      if (ids.size !== tabs.length || !canReleaseEditorFilesTogether(before, ids)) {
        return false
      }
      if (!closeEditorBatch(set, get, tabs, 'selection')) {
        return false
      }
      editorTabsRetirement(set, get, before, tabs, 'sequential')()
      return true
    },
    closeUnifiedTabs: (tabIds) => {
      const before = get()
      const selected = new Set(tabIds)
      const workspaceIds = new Set<string>()
      for (const id of selected) {
        const workspaceId = editorTabWorkspace(before.unifiedTabsByWorktree, id)
        if (workspaceId) {
          workspaceIds.add(workspaceId)
        }
      }
      const tabs = [...workspaceIds].flatMap((id) =>
        (before.unifiedTabsByWorktree[id] ?? []).filter(
          (tab) => selected.has(tab.id) && !isTabClosePending(tab.id)
        )
      )
      closeRetiringTabs(set, get, tabs)
      const waiting = tabs.filter((tab) => isPendingTab(tab.id))
      if (waiting.length < tabs.length) {
        // Tabs closed here retire now, as when none waits on main: a server tab closing on its
        // layout beside them must not hold their host close until its frame redrew them (#68892).
        editorTabsRetirement(
          set,
          get,
          before,
          tabs.filter((tab) => !waiting.includes(tab))
        )()
      }
      if (waiting.length === 0) {
        return
      }
      const retire = editorTabsRetirement(set, get, before, waiting)
      const retireAfterAnswers = (): void => {
        const pending = waiting.filter((tab) => isPendingTab(tab.id)).map((tab) => tab.id)
        if (pending.length > 0) {
          afterPendingTabs(pending, retireAfterAnswers)
        } else {
          retire()
        }
      }
      retireAfterAnswers()
    },
    closeOtherTabs: (tabId) => {
      const state = get()
      const found = findTabAndWorktree(state.unifiedTabsByWorktree, tabId)
      if (!found) {
        return []
      }
      const { tab, worktreeId } = found
      const group = findGroupForTab(state.groupsByWorktree, worktreeId, tab.groupId)
      if (!group) {
        return []
      }
      const closedIds = (state.unifiedTabsByWorktree[worktreeId] ?? [])
        .filter((item) => item.groupId === group.id && item.id !== tabId && !item.isPinned)
        .map((item) => item.id)
      get().closeUnifiedTabs(closedIds)
      return closedIds
    },

    closeTabsToRight: (tabId) => closeTabsOnSide(tabId, 'right'),
    closeTabsToLeft: (tabId) => closeTabsOnSide(tabId, 'left')
  }
}
