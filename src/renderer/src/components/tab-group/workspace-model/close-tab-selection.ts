import { buildByIdIndex } from '../../../../../shared/collections/first-row-by-id-index'
import { MIO_LAYOUT_OWNER_IS_MAIN } from '../../../../../shared/workspace-layout/layout-owner-switch'
import { openFileIndex } from '@/store/slices/editor/tabs/workspace-editor-files'
import type { AppState } from '@/store/types'

export function closeTabSelection(
  state: AppState,
  worktreeId: string,
  tabIds: readonly string[],
  closeOne: (tabId: string) => void,
  afterBatch?: () => void
): void {
  if (MIO_LAYOUT_OWNER_IS_MAIN || tabIds.length < 3) {
    for (const id of tabIds) {
      closeOne(id)
    }
    return
  }
  const tabs = buildByIdIndex(state.unifiedTabsByWorktree[worktreeId] ?? [])
  const files = openFileIndex(state.openFiles)
  const candidates: string[] = []
  function tryBatch(): boolean {
    if (candidates.length < 3 || !state.tryCloseCleanEditorTabs(worktreeId, candidates)) {
      return false
    }
    afterBatch?.()
    return true
  }
  function closeEditors(): void {
    if (!tryBatch()) {
      const last = candidates.pop()
      if (!tryBatch()) {
        for (const id of candidates) {
          closeOne(id)
        }
      }
      if (last !== undefined) {
        closeOne(last)
      }
    }
    candidates.length = 0
  }
  for (const id of tabIds) {
    const tab = tabs.get(id)
    const file = tab?.contentType === 'editor' ? files.get(tab.entityId) : undefined
    if (
      file?.mode === 'edit' &&
      !file.isDirty &&
      !tab?.isPinned &&
      !(file.id in state.editorDrafts)
    ) {
      candidates.push(id)
    } else {
      closeEditors()
      closeOne(id)
    }
  }
  closeEditors()
}
