import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import type { WorktreeOperationRouteState } from '@/lib/workspace/ownership/worktree-operation-route'
import { recordWebSessionCloseIntent } from './web-session-close-intent'
import { isServerFrameDrawnWorkspace } from '../frame-drawn/frame-drawn-server-workspace-set'
import { isRowlessDiffView } from '../../../../../shared/workspace-layout/published-layout/session-tabs-rowless-tabs'
import { toHostSessionTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { buildByIdIndex } from '../../../../../shared/collections/first-row-by-id-index'
import { groupedBy } from '../../../../../shared/collections/grouped-by'

export type MirroredEditorCloseState = WorktreeOperationRouteState & {
  openFiles: readonly OpenFile[]
  unifiedTabsByWorktree: Record<string, Tab[]>
}

export function mirroredEditorCloseNotifier(state: MirroredEditorCloseState, count: number) {
  const files = count > 1 ? buildByIdIndex(state.openFiles) : undefined
  const tabsByWorkspace = new Map<string, Map<string, Tab[]>>()
  return (worktreeId: string, fileId: string, tabId?: string): boolean => {
    if (!files) {
      return notifyHostOfMirroredEditorClose(state, worktreeId, fileId, tabId)
    }
    return notifyMirroredFile(state, worktreeId, files.get(fileId), tabId, tabsByWorkspace)
  }
}

// Mirrored editors republish after local-only close; host RPC retires its tab and intent suppresses stale snapshots. Callers still close locally; only mirrored/frame-drawn files notify the host.
export function notifyHostOfMirroredEditorClose(
  state: MirroredEditorCloseState,
  worktreeId: string | null | undefined,
  fileId: string,
  /** Limits the close to this one view of the file. */
  tabId?: string
): boolean {
  if (!worktreeId) {
    return false
  }
  const file = state.openFiles.find((candidate) => candidate.id === fileId)
  return notifyMirroredFile(state, worktreeId, file, tabId)
}

function notifyMirroredFile(
  state: MirroredEditorCloseState,
  worktreeId: string,
  file: OpenFile | undefined,
  tabId: string | undefined,
  tabsByWorkspace?: Map<string, Map<string, Tab[]>>
): boolean {
  if (!worktreeId || !file) {
    return false
  }
  // A server's frames list only its own tabs, so every editor tab they draw is the server's.
  const frameDrawn =
    file.runtimeEnvironmentId != null &&
    isServerFrameDrawnWorkspace(file.runtimeEnvironmentId, worktreeId)
  if (!file.mirroredFromRuntimeSession && !frameDrawn) {
    return false
  }
  // Only legacy records need catalog inference; snapshots capture their authoritative runtime owner.
  const runtimeEnvironmentId =
    file.runtimeEnvironmentId === undefined
      ? // Why: closing on a guessed twin would retire the other host's tab; the local close still runs.
        runtimeEnvironmentIdUnlessTwin(state, worktreeId, 'close a mirrored editor tab on its host')
      : file.runtimeEnvironmentId
  if (!runtimeEnvironmentId?.trim()) {
    return false
  }
  // A mirrored unified tab carries the host's tab id as `id` and the local file id as `entityId`; the host close RPC resolves by id.
  let candidates = state.unifiedTabsByWorktree[worktreeId] ?? []
  if (tabsByWorkspace) {
    let byFile = tabsByWorkspace.get(worktreeId)
    if (!byFile) {
      byFile = groupedBy(candidates, (tab) => tab.entityId)
      tabsByWorkspace.set(worktreeId, byFile)
    }
    candidates = byFile.get(file.id) ?? []
  }
  const unifiedTabs = candidates.filter(
    (tab) =>
      (tab.contentType === 'editor' || tab.contentType === 'diff') &&
      tab.entityId === file.id &&
      (tabId === undefined || tab.id === tabId) &&
      // A combined diff has no session row: its close goes by the server's layout (#68892), and a
      // tab_not_found here would redraw it.
      !(frameDrawn && tab.contentType === 'diff' && isRowlessDiffView(file))
  )
  if (unifiedTabs.length === 0) {
    return false
  }
  // Record intent before dynamic import or intervening snapshots flash the old path back; RPC re-records idempotently.
  for (const tab of frameDrawn ? [] : unifiedTabs) {
    recordWebSessionCloseIntent(
      { environmentId: runtimeEnvironmentId },
      worktreeId,
      toHostSessionTabId(tab.id),
      Date.now()
    )
  }
  // Lazy import avoids editor-slice → session → store cyclic initialization in full-suite order.
  void import('../actions/web-runtime-session-tab-lifecycle').then(
    ({ closeWebRuntimeSessionTab }) =>
      Promise.all(
        unifiedTabs.map((tab) =>
          closeWebRuntimeSessionTab({
            worktreeId,
            tabId: tab.id,
            environmentId: runtimeEnvironmentId,
            reason: 'user'
          })
        )
      )
  )
  return true
}
