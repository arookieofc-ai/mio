import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  preparePaneDraftMove,
  resolvePaneDraftMoves
} from '@/components/native-chat/drafts/native-chat-pane-draft-moves'
import { collectLeafIds } from '../../../../../shared/workspace-layout/terminal-topology/terminal-pane-layout-tree'

type PaneMoveState = Pick<
  AppState,
  'terminalLayoutsByTabId' | 'tabsByWorktree' | 'unifiedTabsByWorktree'
>

function hostsOfTabs(
  state: PaneMoveState,
  worktreeId: string
): Map<string, ExecutionHostId | undefined> {
  return new Map(
    (state.unifiedTabsByWorktree[worktreeId] ?? [])
      .filter((tab) => tab.contentType === 'terminal')
      .map((tab) => [tab.entityId, tab.executionHostId])
  )
}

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
    const hosts = hostsOfTabs(before, worktreeId)
    for (const [tabId, layout] of Object.entries(after.terminalLayoutsByTabId)) {
      for (const leafId of Object.keys(layout?.ptyIdsByLeafId ?? {})) {
        const source = departed.get(leafId)
        // The draft follows only within one execution host; a remote host's frame may carry none yet.
        if (
          !source ||
          source.sourceTabId === tabId ||
          hosts.get(source.sourceTabId) !== hosts.get(tabId)
        ) {
          continue
        }
        preparePaneDraftMove(
          `${source.sourceTabId}:${leafId}`,
          worktreeId,
          source.ptyId,
          hosts.get(tabId)
        )
      }
    }
  }
  resolvePaneDraftMoves(after)
}
