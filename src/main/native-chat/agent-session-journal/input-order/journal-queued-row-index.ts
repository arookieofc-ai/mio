import type { QueuedMessageRow } from '../queued-messages/queued-message-table'

export function compareQueuedRows(a: QueuedMessageRow, b: QueuedMessageRow): number {
  return (
    a.position - b.position || (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0)
  )
}
