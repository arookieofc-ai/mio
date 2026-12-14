// Combine calls/thoughts after slot selection so every intervening visible row ends the run.

import { agentJournalItemSubagentId } from '../../../../../../shared/agent-session/journal/agent-session-journal-producer'
import {
  nativeChatWorkRunMember,
  nativeChatWorkRunSpans,
  type NativeChatWorkRunRow
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-work-run'
import {
  type NativeChatRowTypography,
  estimateNativeChatRowHeight,
  nativeChatRowContentMetrics,
  nativeChatWorkRunContentMetrics
} from '../../viewport/virtualization/native-chat-row-height-estimate'
import type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot
} from '../../conversation/slots/native-chat-transcript-slots'

const STANDALONE_ROW: NativeChatWorkRunRow = { member: null, draws: true, scope: undefined }

function workRunRow(slot: NativeChatTranscriptSlot): NativeChatWorkRunRow {
  if (slot.kind !== 'message' || !slot.drawsMessage) {
    return STANDALONE_ROW
  }
  const member = nativeChatWorkRunMember(slot.message, slot.receipt !== undefined, false)
  if (member === null) {
    return STANDALONE_ROW
  }
  return {
    member,
    draws: true,
    scope: `${agentJournalItemSubagentId(slot.message)}:${slot.turnKey}`
  }
}

function workRunSlot(
  members: readonly NativeChatMessageSlot[],
  headIsLead: boolean,
  typography: NativeChatRowTypography | undefined
): NativeChatMessageSlot {
  const head = members[0]!
  // A turn's bar sits on its first row and its diff entry on its last, so the run takes each from there.
  const { openedPullRequests } = members.at(-1)!
  return {
    ...head,
    workRun: members.map((member) => member.message),
    trailingRun: members.some((member) => member.trailingRun),
    openedPullRequests,
    estimatedHeight: estimateNativeChatRowHeight(
      nativeChatWorkRunContentMetrics(
        nativeChatRowContentMetrics(head.message, typography),
        headIsLead
      ),
      {
        hasReceipt: false,
        hasStatus: head.status !== undefined,
        hasOpenedPullRequests: (openedPullRequests?.length ?? 0) > 0
      },
      typography
    )
  }
}

export function nativeChatTranscriptWorkRuns(
  slots: readonly NativeChatTranscriptSlot[],
  typography?: NativeChatRowTypography
): NativeChatTranscriptSlot[] {
  const rows = slots.map(workRunRow)
  const spans = nativeChatWorkRunSpans(rows)
  if (spans.length === 0) {
    return slots.slice()
  }
  const runAt = new Map<number, NativeChatMessageSlot[]>()
  const joined = new Set<number>()
  for (const span of spans) {
    runAt.set(
      span[0]!,
      span.flatMap((index) => {
        const slot = slots[index]
        return slot?.kind === 'message' ? [slot] : []
      })
    )
    for (const index of span.slice(1)) {
      joined.add(index)
    }
  }
  const result: NativeChatTranscriptSlot[] = []
  for (const [index, slot] of slots.entries()) {
    const members = runAt.get(index)
    if (members) {
      result.push(workRunSlot(members, rows[index]?.member === 'lead', typography))
    } else if (!joined.has(index)) {
      result.push(slot)
    }
  }
  return result
}
