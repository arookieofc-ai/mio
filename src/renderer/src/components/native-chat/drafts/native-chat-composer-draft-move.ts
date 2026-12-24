import {
  appendToNativeChatComposerDraft,
  readNativeChatComposerDraft
} from './native-chat-composer-draft-store'
import { deleteNativeChatComposerDraft } from './native-chat-composer-draft-removal'
import {
  deferredRemovals,
  load,
  records,
  resolveNativeChatComposerDraftOwner,
  type NativeChatDraftPosition
} from './native-chat-composer-draft-memory'
import type {
  NativeChatComposerDraft,
  NativeChatComposerDraftOwner
} from './native-chat-composer-draft-storage'
import {
  moveNativeChatPendingAttachments,
  nativeChatPendingAttachmentSnapshot
} from '../attachments/chips/native-chat-pending-attachment-cache'
import { moveDictationDraft } from '../../dictation/dictation-composer-registry'
import { nativeChatPastedTextOperations } from '../paste/native-chat-pasted-text-reference'
import {
  hasNativeChatStagedFiles,
  moveNativeChatStagedFiles,
  reconcileNativeChatStagedDraft
} from './native-chat-draft-attachment-staging'
import {
  terminalLeafMovePaneKeys,
  type TerminalLeafMoveRequest
} from '../../../../../shared/workspace-layout/terminal-topology/terminal-leaf-move'
import {
  forgetPaneDraftMove,
  paneDraftMoveLeavesItsHost,
  preparePaneDraftMove
} from './native-chat-pane-draft-moves'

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
    return
  }
  // Mark before the read so a late hydration still finds the move; the frame follower finishes it.
  preparePaneDraftMove(from, move.worktreeId, move.ptyId, host)
  if (!records.has(from)) {
    return
  }
  moveNativeChatComposerDraft(from, to, resolveNativeChatComposerDraftOwner(to), undefined)
}

/** Transfer the live draft synchronously; storage acknowledgement only governs source cleanup. */
export function moveNativeChatComposerDraft(
  sourceScope: string,
  destinationScope: string,
  owner?: NativeChatComposerDraftOwner,
  position?: (draft: NativeChatComposerDraft) => NativeChatDraftPosition
): void {
  if (sourceScope === destinationScope) {
    return
  }
  const source = readNativeChatComposerDraft(sourceScope)
  moveNativeChatStagedFiles(sourceScope, destinationScope)
  moveNativeChatPendingAttachments(sourceScope, destinationScope)
  moveDictationDraft(sourceScope, destinationScope)
  for (const operation of nativeChatPastedTextOperations.values()) {
    if (operation.scopeKey === sourceScope) {
      operation.scopeKey = destinationScope
    }
  }
  if (source.text !== '' || source.images.length > 0) {
    const durable = appendToNativeChatComposerDraft(destinationScope, source, owner, position)
    const destination = records.get(destinationScope)
    if (!durable && destination) {
      deferredRemovals.set(sourceScope, { destinationScope, savedAt: destination.savedAt })
    }
  }
  reconcileNativeChatStagedDraft(destinationScope, records.get(destinationScope))
  deleteNativeChatComposerDraft(sourceScope)
}
