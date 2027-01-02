import { useMemo } from 'react'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import type { NativeChatTurnJournal } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-turn-membership'
import { nativeChatMessagesWaitingBehindLiveTurn } from '../../../../../../src/shared/native-chat/transcript/turns/native-chat-messages-waiting-behind-live-turn'
import { noteRevisedInPlace } from '../../../../../../src/shared/agent-session/view/revised-in-place-lists'

export function mobileNativeChatWithReply(
  rows: readonly NativeChatMessage[],
  index: number,
  reply: NativeChatMessage
) {
  const updated = rows.slice()
  updated[index] = reply
  noteRevisedInPlace(updated, rows, [index])
  return updated
}

export function useMobileNativeChatWaitingRows({
  enabled,
  rows,
  turnJournal,
  stopping,
  quiet,
  currentRows,
  reply,
  settled,
  tailIndex
}: {
  enabled: boolean
  rows: readonly NativeChatMessage[]
  turnJournal: NativeChatTurnJournal | null
  stopping: boolean
  quiet: {
    ids: ReadonlySet<string>
    shown: readonly NativeChatMessage[]
  } | null
  currentRows: readonly NativeChatMessage[]
  reply: NativeChatMessage | undefined
  settled: boolean
  tailIndex: number
}): {
  listMessages: readonly NativeChatMessage[]
  waitingRows: readonly { item: NativeChatMessage; index: number }[]
  indexById: ReadonlyMap<string, number> | null
} {
  const waitingIds = useMemo(
    () =>
      enabled
        ? nativeChatMessagesWaitingBehindLiveTurn(
            rows,
            turnJournal?.items,
            stopping,
            turnJournal?.submissions,
            turnJournal ?? {}
          )
        : null,
    [enabled, rows, stopping, turnJournal]
  )
  return useMemo(() => {
    if (!waitingIds?.size && !quiet?.ids.size) {
      return { listMessages: currentRows, waitingRows: [], indexById: null }
    }
    const shown = quiet?.shown ?? rows
    const latest = reply && !settled ? mobileNativeChatWithReply(shown, tailIndex, reply) : shown
    return {
      // Rows merged into a later one are among the quiet ids, and draw inside it.
      listMessages: latest.filter(
        (message) => !waitingIds?.has(message.id) && !quiet?.ids.has(message.id)
      ),
      waitingRows: currentRows.flatMap((item, index) =>
        waitingIds?.has(item.id) ? [{ item, index }] : []
      ),
      indexById: new Map(currentRows.map((message, index) => [message.id, index]))
    }
  }, [currentRows, quiet, reply, rows, settled, tailIndex, waitingIds])
}
