import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import type { AppState } from '@/store/types'
import { deferredRemovals, load, records } from './native-chat-composer-draft-memory'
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

export function forgetPaneDraftMove(from: string): void {
  pending.delete(from)
}

export function resetPaneDraftMovesForTests(): void {
  pending.clear()
}

function holdsPaneInput(scope: string): boolean {
  return (
    records.has(scope) ||
    deferredRemovals.has(scope) ||
    hasNativeChatStagedFiles(scope) ||
    nativeChatPendingAttachmentSnapshot(scope).length > 0
  )
}

/** An unstamped terminal tab runs on this machine, so it and a stamped `local` tab are one host. */
function tabHost(hostId: string | undefined): string {
  return hostId ?? LOCAL_EXECUTION_HOST_ID
}

/** A draft never follows its pane to another execution host, nor into another host's draft. */
export function paneDraftMoveLeavesItsHost(from: string, to: string, targetHost?: string): boolean {
  const expectedHost =
    pending.get(from)?.executionHostId ?? records.get(from)?.owner?.executionHostId
  const destinationHost = records.get(to)?.owner?.executionHostId ?? targetHost
  return Boolean(
    expectedHost && destinationHost && tabHost(expectedHost) !== tabHost(destinationHost)
  )
}

type PaneDraftMoveTarget =
  /** No tab in this worktree binds the terminal yet, so the move stays pending. */
  | { kind: 'waiting' }
  /** The tab holding the terminal belongs to another host, so this draft stays here. */
  | { kind: 'left_host' }
  | { kind: 'tab'; tabId: string; executionHostId?: string }

/** The tab main placed the moved terminal in, once this worktree's tabs name it. */
function moveTargetOf(
  state: Pick<AppState, 'terminalLayoutsByTabId' | 'unifiedTabsByWorktree'>,
  worktreeId: string,
  sourceTabId: string,
  leafId: string,
  move: PendingPaneDraftMove
): PaneDraftMoveTarget {
  const tabs = (state.unifiedTabsByWorktree[worktreeId] ?? []).filter(
    (tab) => tab.contentType === 'terminal'
  )
  // A move never leaves the host its terminal started on, even when the caller did not name one.
  const startedOn =
    move.executionHostId ?? tabs.find((tab) => tab.entityId === sourceTabId)?.executionHostId
  let found: Extract<PaneDraftMoveTarget, { kind: 'tab' }> | undefined
  let elsewhere = false
  for (const [tabId, layout] of Object.entries(state.terminalLayoutsByTabId)) {
    const bound = layout?.ptyIdsByLeafId?.[leafId]
    if (tabId === sourceTabId || !bound || (move.ptyId && bound !== move.ptyId)) {
      continue
    }
    const tab = tabs.find((candidate) => candidate.entityId === tabId)
    // Why: an unknown tab may belong to another environment or worktree.
    if (!tab) {
      continue
    }
    if (startedOn && tabHost(tab.executionHostId) !== tabHost(startedOn)) {
      elsewhere = true
      continue
    }
    found = {
      kind: 'tab',
      tabId,
      ...(tab.executionHostId ? { executionHostId: tab.executionHostId } : {})
    }
  }
  return found ?? (elsewhere ? { kind: 'left_host' } : { kind: 'waiting' })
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
    const target = moveTargetOf(state, move.worktreeId, source.tabId, source.leafId, move)
    if (target.kind === 'left_host') {
      pending.delete(from)
      continue
    }
    if (target.kind === 'waiting') {
      continue
    }
    const to = `${target.tabId}:${source.leafId}`
    // Why: the destination draft may name a host this move must not overwrite.
    if (paneDraftMoveLeavesItsHost(from, to, target.executionHostId)) {
      pending.delete(from)
      continue
    }
    // Nothing typed or attached: the move has nothing to carry, so it stops waiting.
    if (!holdsPaneInput(from)) {
      pending.delete(from)
      continue
    }
    moveNativeChatComposerDraft(from, to)
    pending.delete(from)
  }
}
