import type { NativeChatMessage } from '../../native-chat-types'
import { NATIVE_CHAT_STREAMING_ID } from '../streaming/native-chat-streaming'
import {
  isLaunchPromptMessageId,
  isPendingMessageId
} from '../pending-sends/native-chat-pending-sends'
import {
  compareNativeChatTranscriptMessages,
  orderNativeChatTranscriptEntries
} from '../native-chat-transcript-projection'

// Clocks cannot order a null-timestamp preview against a client send or a remote transcript.
export function nativeChatDisplaySortRank(message: NativeChatMessage): number {
  if (message.queued || message.pendingSend === 'queued') {
    return 3
  }
  if (message.id === NATIVE_CHAT_STREAMING_ID) {
    return 2
  }
  if (
    message.pendingSend ||
    isPendingMessageId(message.id) ||
    isLaunchPromptMessageId(message.id)
  ) {
    return 1
  }
  return 0
}

export function compareNativeChatDisplayMessages(
  a: NativeChatMessage,
  b: NativeChatMessage
): number {
  const rank = nativeChatDisplaySortRank(a)
  const difference = rank - nativeChatDisplaySortRank(b)
  return difference || (rank === 0 ? compareNativeChatTranscriptMessages(a, b) : 0)
}

export function orderNativeChatDisplayEntries<T>(
  entries: readonly T[],
  messageOf: (entry: T) => NativeChatMessage
): T[] {
  const tiers: T[][] = [[], [], [], []]
  for (const entry of entries) {
    tiers[nativeChatDisplaySortRank(messageOf(entry))]!.push(entry)
  }
  const ordered = orderNativeChatTranscriptEntries(tiers[0]!, messageOf)
  for (let rank = 1; rank < tiers.length; rank++) {
    for (const entry of tiers[rank]!) {
      ordered.push(entry)
    }
  }
  return ordered
}

export function orderNativeChatDisplayMessages(
  messages: readonly NativeChatMessage[]
): NativeChatMessage[] {
  return orderNativeChatDisplayEntries(messages, (message) => message)
}
