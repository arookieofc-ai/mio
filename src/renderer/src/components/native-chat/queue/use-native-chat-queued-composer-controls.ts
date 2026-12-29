import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { useEditNewestQueuedMessage } from './use-edit-newest-queued-message'

export function useNativeChatQueuedComposerControls(args: {
  head: QueuedMessageCard | null
  editingMessageId: string | undefined
  inFlight: ReadonlyMap<string, string>
  steerHead: () => boolean
  editing: { editor?: { acquiring: boolean }; capable: boolean }
  cards: readonly QueuedMessageCard[]
  readBusy: () => ReadonlyMap<string, string>
  edit: (messageId: string) => Promise<void>
}) {
  const editNewestQueued = useEditNewestQueuedMessage({
    editing: args.editing,
    cards: args.cards,
    readBusy: args.readBusy,
    edit: args.edit
  })
  return {
    steerHead:
      args.head !== null &&
      args.editingMessageId !== args.head.messageId &&
      !args.inFlight.has(args.head.messageId)
        ? args.steerHead
        : undefined,
    editNewestQueued
  }
}
