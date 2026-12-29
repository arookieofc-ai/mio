import { useCallback } from 'react'
import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { editNewestQueuedMessage } from './edit-newest-queued-message'

export function useEditNewestQueuedMessage(args: {
  editing: {
    editor?: { acquiring: boolean }
    capable: boolean
  }
  cards: readonly QueuedMessageCard[]
  readBusy: () => ReadonlyMap<string, string>
  edit: (messageId: string) => Promise<void>
}): () => boolean {
  return useCallback(
    () =>
      editNewestQueuedMessage({
        acquiring: args.editing.editor?.acquiring,
        capable: args.editing.capable,
        cards: args.cards,
        busy: args.readBusy(),
        edit: args.edit,
        queueKey: '\u0000queue'
      }),
    [args]
  )
}
