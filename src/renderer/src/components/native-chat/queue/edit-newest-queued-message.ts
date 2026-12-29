import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'

export function editNewestQueuedMessage(args: {
  acquiring: boolean | undefined
  capable: boolean
  cards: readonly QueuedMessageCard[]
  busy: ReadonlyMap<string, string>
  edit: (messageId: string) => Promise<void>
  queueKey: string
}): boolean {
  if (args.acquiring !== undefined) {
    return args.acquiring
  }
  const newest = args.capable
    ? args.cards.findLast((card) => !card.notEditable && !card.from)
    : undefined
  if (!newest) {
    return false
  }
  if (
    newest.hold !== 'sending' &&
    !args.busy.has(newest.messageId) &&
    args.busy.get(args.queueKey) !== 'sendAll'
  ) {
    void args.edit(newest.messageId)
  }
  return true
}
