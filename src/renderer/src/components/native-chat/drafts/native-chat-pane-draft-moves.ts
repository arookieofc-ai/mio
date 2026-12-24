import { makePaneKey, parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import {
  terminalLeafMovePaneKeys,
  type TerminalLeafMoveRequest
} from '../../../../../shared/workspace-layout/terminal-topology/terminal-leaf-move'
import type { AppState } from '@/store/types'
import {
  deferredRemovals,
  load,
  records,
  resolveNativeChatComposerDraftOwner
} from './native-chat-composer-draft-memory'
import { moveNativeChatComposerDraft } from './native-chat-composer-draft-move'
import { hasNativeChatStagedFiles } from './native-chat-draft-attachment-staging'
import { nativeChatPendingAttachmentSnapshot } from '../attachments/chips/native-chat-pending-attachment-cache'

/** A pane move main may not have shown yet: the draft follows the binding, not the reply. */
type PendingPaneDraftMove = {
  worktreeId: string
  ptyId?: string
  /** The host the move stays on; a tab on any other host never receives the draft. */
  executionHostId?: string
}

const pending = new Map<string, PendingPaneDraftMove>()

export function preparePaneDraftMove(
  from: string,
  worktreeId: string,
  ptyId: string | null | undefined,
  executionHostId?: string
): void {
  pending.set(from, {
    worktreeId,
    ...(ptyId ? { ptyId } : {}),
    ...(executionHostId ? { executionHostId } : {})
  })
}

function forgetPaneDraftMove(from: string): void {
  pending.delete(from)
}

export function resetPaneDraftMovesForTests(): void {
  pending.clear()
}

function hasDraftOrAttachments(scope: string): boolean {
  return (
    records.has(scope) ||
    hasNativeChatStagedFiles(scope) ||
    nativeChatPendingAttachmentSnapshot(scope).length > 0
  )
}

/** An ordinary shell can move during startup. Any saved draft follows once the read finishes. */
export function canMoveNativeChatPaneDraft(scope: string, showingChat: boolean): boolean {
  return (load.hydrated && !load.gaveUp) || (!showingChat && !hasDraftOrAttachments(scope))
}

/** A renderer can go away after main commits but before the frame or command reply arrives. */
export function trackPaneDraftMove(
  from: string,
  worktreeId: string,
  ptyId?: string | null,
  host?: string
): ((outcome?: 'unconfirmed' | 'refused') => void) | undefined {
  if (!ptyId) {
    return
  }
  preparePaneDraftMove(from, worktreeId, ptyId, host)
  return (outcome) => {
    // A refusal leaves the pane in place, so its draft must not follow it later.
    if (outcome === 'refused') {
      forgetPaneDraftMove(from)
    } else if (outcome === 'unconfirmed') {
      preparePaneDraftMove(from, worktreeId, ptyId, host)
    }
  }
}

/** Carry a pane's chat input to the tab that now holds its terminal. */
export function moveNativeChatPaneDraft(move: TerminalLeafMoveRequest, host?: string): void {
  const { from, to } = terminalLeafMovePaneKeys(move)
  if (from === to) {
    return
  }
  // A draft stays with the shell it was typed against; another host never receives it.
  if (paneDraftMoveLeavesItsHost(from, to, host)) {
    forgetPaneDraftMove(from)
    return
  }
  if (!load.hydrated) {
    preparePaneDraftMove(from, move.worktreeId, move.ptyId, host)
    return
  }
  forgetPaneDraftMove(from)
  moveNativeChatComposerDraft(from, to, resolveNativeChatComposerDraftOwner(to))
}

export function paneTabHost(
  state: Pick<AppState, 'unifiedTabsByWorktree'>,
  worktreeId: string,
  tabId: string
): string | undefined {
  const tab = state.unifiedTabsByWorktree[worktreeId]?.find(
    (tab) => tab.contentType === 'terminal' && tab.entityId === tabId
  )
  return tab && (tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID)
}

function paneDraftMoveLeavesItsHost(from: string, to: string, targetHost?: string): boolean {
  const sources = [pending.get(from)?.executionHostId, records.get(from)?.owner?.executionHostId]
  const targets = [targetHost, records.get(to)?.owner?.executionHostId]
  const hosts = new Set([...sources, ...targets].filter(Boolean))
  return hosts.size > 1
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
    // A replacement shell owns the leaf now, so the draft typed for the old one never follows.
    const sourceBound = state.terminalLayoutsByTabId[source.tabId]?.ptyIdsByLeafId?.[source.leafId]
    if (move.ptyId && sourceBound && sourceBound !== move.ptyId) {
      pending.delete(from)
      continue
    }
    if (!deferredRemovals.has(from) && !hasDraftOrAttachments(from)) {
      pending.delete(from)
      continue
    }
    const host =
      move.executionHostId ??
      paneTabHost(state, move.worktreeId, source.tabId) ??
      records.get(from)?.owner?.executionHostId
    if (!host) {
      continue
    }
    const target = state.unifiedTabsByWorktree[move.worktreeId]?.find((tab) => {
      if (
        tab.contentType !== 'terminal' ||
        tab.entityId === source.tabId ||
        (tab.executionHostId ?? LOCAL_EXECUTION_HOST_ID) !== host
      ) {
        return false
      }
      const bound = state.terminalLayoutsByTabId[tab.entityId]?.ptyIdsByLeafId?.[source.leafId]
      return bound && (!move.ptyId || bound === move.ptyId)
    })
    if (!target) {
      continue
    }
    const to = makePaneKey(target.entityId, source.leafId)
    if (!paneDraftMoveLeavesItsHost(from, to, host)) {
      moveNativeChatComposerDraft(from, to)
    }
    pending.delete(from)
  }
}
