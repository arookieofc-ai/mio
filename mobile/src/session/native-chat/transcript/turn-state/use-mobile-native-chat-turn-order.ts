import { useMemo, useState } from 'react'
import { rowsBesideStreamedText } from '../../../../../../src/shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { isQuietBotResult } from '../../../../../../src/shared/bot-quiet-result'
import { foldBotItemNotes } from '../../../../../../src/shared/bots/bot-item-note-runs'
import { createNativeChatTaskListHistory } from '../../../../../../src/shared/native-chat/input/task-lists/native-chat-task-list-history'
import { isNativeChatMioCard } from '../../../../../../src/shared/native-chat/native-chat-mio-card'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { sameNativeChatRowPlacement } from '../../../../../../src/shared/native-chat/transcript/native-chat-transcript-projection'
import { nativeChatRowsInDrawOrder } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-grouping'
import {
  createNativeChatTurnMembershipSelector,
  type NativeChatTurnJournal
} from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-membership'

const NO_TURN_KEYS: readonly undefined[] = []

function plainReply(message: NativeChatMessage): boolean {
  return (
    (message.role === 'assistant' || message.role === 'reasoning') &&
    message.blocks.length > 0 &&
    message.blocks.every(
      (block) =>
        block.type === 'text' &&
        Object.keys(block).length === 2 &&
        block.text.trim().length > 0 &&
        !isQuietBotResult(block.text)
    ) &&
    !message.from &&
    !message.queued &&
    !message.sentWhileStopping &&
    !isNativeChatMioCard(message)
  )
}

function sameTurnLayout(
  before: readonly NativeChatMessage[],
  messages: readonly NativeChatMessage[]
) {
  const previous = before.at(-1)
  const next = messages.at(-1)
  if (
    messages.length !== before.length ||
    !previous ||
    !next ||
    previous.blocks.length !== next.blocks.length ||
    !plainReply(previous) ||
    !plainReply(next) ||
    !sameNativeChatRowPlacement(previous, next)
  ) {
    return false
  }
  for (let index = 0; index < messages.length - 1; index += 1) {
    if (messages[index] !== before[index]) {
      return false
    }
  }
  return true
}

function useTurnJournal(journal: NativeChatTurnJournal | null) {
  const items = journal && rowsBesideStreamedText(journal.items)
  const submissions = journal?.submissions
  const latestTurn = journal?.latestTurn
  const working = journal?.working
  return useMemo(
    () => (items && submissions ? { items, submissions, latestTurn, working } : null),
    [items, submissions, latestTurn, working]
  )
}

export function useMobileNativeChatTurnOrder(
  messages: readonly NativeChatMessage[],
  enabled: boolean,
  journal: NativeChatTurnJournal | null
) {
  const turnJournal = useTurnJournal(journal)
  const [selectMembership] = useState(createNativeChatTurnMembershipSelector)
  const [held, setHeld] = useState(messages)
  const structure = useMemo(
    () => (held === messages || sameTurnLayout(held, messages) ? held : messages),
    [held, messages]
  )
  if (structure !== held) {
    setHeld(structure)
  }
  const [taskHistory] = useState(createNativeChatTaskListHistory)
  const taskListPredecessors = useMemo(() => taskHistory(structure), [structure, taskHistory])
  const order = useMemo(() => {
    const membership = enabled ? selectMembership(structure, turnJournal) : undefined
    const drawOrder = membership?.drawOrder ?? null
    const turnKeys = membership
      ? nativeChatRowsInDrawOrder(membership.turnKeys, drawOrder)
      : NO_TURN_KEYS
    const tail = structure.length - 1
    return {
      rows: foldBotItemNotes(nativeChatRowsInDrawOrder(structure, drawOrder), turnKeys),
      tailIndex: drawOrder ? drawOrder.indexOf(tail) : tail,
      turnKeys,
      liveTurnKey: membership?.liveTurnKey,
      partialTurnKey: membership?.partialTurnKey,
      unresolvedRowIds: membership?.unresolvedRowIds
    }
  }, [enabled, selectMembership, structure, turnJournal])
  return {
    ...order,
    turnJournal,
    taskListPredecessors,
    reply: structure === messages ? undefined : messages.at(-1)
  }
}
