// An ACP call's completion can repeat each file it changed as a `diff` item of its own, which
// renders as a Diff row beside the call's. Readers count the pair once, so saved journals and
// rows from any host version agree.

import { parseAgentJournalItemKey } from '../../agent-session/journal/agent-session-journal-item-key'
import { spelledProviderTimelineItemKey } from '../../agent-session/journal/provider-timeline-item-key'
import type { NativeChatToolCallBlock } from '../native-chat-types'
import type { NativeChatEditFileSummary } from './native-chat-edit-patch-files'
import { nativeChatToolCategory } from './native-chat-tool-icon'

/** The provider key of the `diff` item repeating `path` from the call `toolCallId`. */
export function acpCompanionDiffKey(toolCallId: string, path: string): string {
  return `diff:${JSON.stringify([toolCallId, path])}`
}

const ENCODED_KEY_PREFIX = encodeURIComponent('diff:["')
/** Ends the call id: every quote inside its JSON string is escaped. */
const ENCODED_CALL_ID_END = encodeURIComponent('","')
const ENCODED_QUOTE_LENGTH = encodeURIComponent('"').length

const owners = new WeakMap<NativeChatToolCallBlock, string | null>()

/** The call a Diff row repeats, read from the row id (the journal item key). */
export function companionDiffCallId(block: NativeChatToolCallBlock): string | null {
  if (block.name !== 'Diff' || block.callId === undefined) {
    return null
  }
  let owner = owners.get(block)
  if (owner === undefined) {
    owner = readCompanionDiffCallId(block.callId)
    owners.set(block, owner)
  }
  return owner
}

function readCompanionDiffCallId(itemId: string): string | null {
  const identity = parseAgentJournalItemKey(itemId)
  const key =
    identity?.provider === 'legacy' ? spelledProviderTimelineItemKey(identity.recordId) : null
  if (!key?.startsWith(ENCODED_KEY_PREFIX)) {
    return null
  }
  // A long key keeps only a head before its digest, cut after the call id that leads it.
  const idEnd = key.indexOf(ENCODED_CALL_ID_END, ENCODED_KEY_PREFIX.length)
  if (idEnd === -1) {
    return null
  }
  try {
    const callId: unknown = JSON.parse(
      decodeURIComponent(
        key.slice(ENCODED_KEY_PREFIX.length - ENCODED_QUOTE_LENGTH, idEnd + ENCODED_QUOTE_LENGTH)
      )
    )
    return typeof callId === 'string' ? callId : null
  } catch {
    return null
  }
}

/** The calls a run's header counts: a Diff row repeating an edit call in the run is that edit. */
export function withoutCompanionDiffs(
  calls: readonly NativeChatToolCallBlock[]
): readonly NativeChatToolCallBlock[] {
  if (!calls.some((call) => companionDiffCallId(call) !== null)) {
    return calls
  }
  const edits = new Set(
    calls.flatMap((call) =>
      call.callId !== undefined &&
      nativeChatToolCategory(call.name, call.mcpIdentity, call.input) === 'fileChange'
        ? [call.callId]
        : []
    )
  )
  return calls.filter((call) => {
    const owner = companionDiffCallId(call)
    return owner === null || !edits.has(owner)
  })
}

/** The files each call's own row counted, so a Diff row repeating one does not count it again. */
export function companionDiffFiles(): {
  count(
    call: NativeChatToolCallBlock,
    files: readonly NativeChatEditFileSummary[],
    turnKey: string,
    fileKey: (path: string) => string
  ): Iterable<[number, NativeChatEditFileSummary]>
} {
  const called = new Map<string, { turnKey: string; files: readonly NativeChatEditFileSummary[] }>()
  return {
    count(call, files, turnKey, fileKey) {
      const owner = companionDiffCallId(call)
      if (owner === null) {
        if (call.callId !== undefined) {
          called.set(call.callId, { turnKey, files })
        }
        return files.entries()
      }
      const repeated = called.get(owner)
      // A call's row without lines (a deleted file's bare section) leaves the Diff to show them.
      return files.flatMap<[number, NativeChatEditFileSummary]>((file, fileIndex) =>
        repeated?.turnKey === turnKey &&
        repeated.files.some(
          (counted) =>
            counted.added + counted.removed > 0 && fileKey(counted.path) === fileKey(file.path)
        )
          ? []
          : [[fileIndex, file]]
      )
    }
  }
}
