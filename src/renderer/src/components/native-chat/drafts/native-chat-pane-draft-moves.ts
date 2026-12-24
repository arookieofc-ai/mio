import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import type { AppState } from '@/store/types'
import { load, records } from './native-chat-composer-draft-memory'
import { moveNativeChatComposerDraft } from './native-chat-composer-draft-move'

/** A pane move main may not have shown yet: the draft follows the binding, not the reply. */
export type PendingPaneDraftMove = {
  worktreeId: string
  ptyId?: string
  executionHostId?: string
  sourceAt: number
  unconfirmed?: boolean
}

const pending = new Map<string, PendingPaneDraftMove>()

export function pendingPaneDraftMoves(): ReadonlyMap<string, PendingPaneDraftMove> {
  return pending
}

export function preparePaneDraftMove(
  from: string,
  worktreeId: string,
  ptyId: string | null | undefined,
  executionHostId?: string,
  unconfirmed?: boolean
): void {
  const existing = pending.get(from)
  pending.set(from, {
    worktreeId,
    ...(ptyId ? { ptyId } : {}),
    ...(executionHostId ? { executionHostId } : {}),
    sourceAt: existing?.sourceAt ?? records.get(from)?.savedAt ?? 0,
    ...(unconfirmed ? { unconfirmed: true } : {})
  })
}

export function forgetPaneDraftMove(from: string): void {
  pending.delete(from)
}

export function resetPaneDraftMovesForTests(): void {
  pending.clear()
}

/** The tab now bound to `leafId` with the moved terminal, if any. */
function targetTabOf(
  state: Pick<AppState, 'terminalLayoutsByTabId'>,
  sourceTabId: string,
  leafId: string,
  ptyId: string | undefined
): string | null {
  for (const [tabId, layout] of Object.entries(state.terminalLayoutsByTabId)) {
    const bound = layout?.ptyIdsByLeafId?.[leafId]
    if (tabId !== sourceTabId && bound && (!ptyId || bound === ptyId)) {
      return tabId
    }
  }
  return null
}

/** A followed draft moves once both panes and the read are in; a missing read keeps waiting. */
export function resolvePaneDraftMoves(
  state: Pick<AppState, 'terminalLayoutsByTabId' | 'unifiedTabsByWorktree'>
): void {
  if (!load.hydrated) {
    return
  }
  for (const [from, move] of pending) {
    const source = parsePaneKey(from)
    if (!source) {
      pending.delete(from)
      continue
    }
    const targetTabId = targetTabOf(state, source.tabId, source.leafId, move.ptyId)
    if (!targetTabId) {
      continue
    }
    if (move.executionHostId) {
      const target = (state.unifiedTabsByWorktree[move.worktreeId] ?? []).find(
        (tab) => tab.contentType === 'terminal' && tab.entityId === targetTabId
      )
      // A remote move the frame cannot vouch for must not bind this window's draft.
      if (target && target.executionHostId !== move.executionHostId) {
        pending.delete(from)
        continue
      }
    }
    if (!records.has(from)) {
      continue
    }
    moveNativeChatComposerDraft(from, `${targetTabId}:${source.leafId}`)
    pending.delete(from)
  }
}
