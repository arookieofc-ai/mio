import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import {
  paneTabHost,
  preparePaneDraftMove,
  resolvePaneDraftMoves
} from '@/components/native-chat/drafts/native-chat-pane-draft-moves'
import { collectLeafIds } from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'

type PaneMoveState = Pick<
  AppState,
  'terminalLayoutsByTabId' | 'tabsByWorktree' | 'unifiedTabsByWorktree'
>

/** Follow a pane move whose reply was lost, or that another client made or reversed. */
export function followFramePaneMoves(before: PaneMoveState, after: PaneMoveState): void {
  for (const [worktreeId, tabs] of Object.entries(before.tabsByWorktree)) {
    let departed: Map<string, { sourceTabId: string; ptyId: string }> | undefined
    for (const { id } of tabs) {
      const previous = before.terminalLayoutsByTabId[id]
      const current = after.terminalLayoutsByTabId[id]
      if (!previous?.ptyIdsByLeafId || previous.root === current?.root) {
        continue
      }
      const remaining = current?.root && new Set(collectLeafIds(current.root))
      for (const leafId in previous.ptyIdsByLeafId) {
        if (remaining?.has(leafId)) {
          continue
        }
        departed ??= new Map()
        departed.set(leafId, { sourceTabId: id, ptyId: previous.ptyIdsByLeafId[leafId] })
      }
    }
    if (!departed) {
      continue
    }
    for (const tab of after.unifiedTabsByWorktree[worktreeId] ?? []) {
      if (tab.contentType !== 'terminal') {
        continue
      }
      const tabId = tab.entityId
      const host = tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID
      const bindings = after.terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId
      for (const [leafId, ptyId] of Object.entries(bindings ?? {})) {
        const source = departed.get(leafId)
        if (
          !source ||
          source.sourceTabId === tabId ||
          !ptyId ||
          source.ptyId !== ptyId ||
          paneTabHost(before, worktreeId, source.sourceTabId) !== host
        ) {
          continue
        }
        preparePaneDraftMove(`${source.sourceTabId}:${leafId}`, worktreeId, ptyId, host)
      }
    }
  }
  resolvePaneDraftMoves(after)
}
