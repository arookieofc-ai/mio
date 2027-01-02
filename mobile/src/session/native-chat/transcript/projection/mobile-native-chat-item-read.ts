import { createContext, type ContextType } from 'react'
import * as z from 'zod'
import { isAdmissibleAgentJournalRenderItem } from '../../../../../../src/shared/agent-session/journal/agent-session-journal-schemas'
import type { AgentJournalRenderItem } from '../../../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { deferredRpc } from '../../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../../transport/rpc/rpc-operation-result-reader'
import type { MobileNativeChatVisualSource } from '../../visual/mobile-native-chat-visual-read'
import type { MobileNativeChatMessageDetail } from './use-mobile-native-chat-message-detail'

const itemReplySchema = z.object({
  item: z.custom<AgentJournalRenderItem>(isAdmissibleAgentJournalRenderItem).nullable()
})

const nativeChatItemRead = deferredRpc.objectOrNull({
  method: 'agentSession.item',
  read: rpcResultVariant('native-chat-item', itemReplySchema)
})

const READ_TIMEOUT_MS = 30_000

// Null for hosts predating agentSession.item.
export const MobileNativeChatItemSourceContext = createContext<
  (MobileNativeChatVisualSource & { messageDetail?: MobileNativeChatMessageDetail | null }) | null
>(null)

// Live publication and selected row values use separate contexts to avoid root fanout below memo.
export const MobileNativeChatRootItemSourceContext =
  createContext<ContextType<typeof MobileNativeChatItemSourceContext>>(null)

// Null means the item is gone; transport/refusal still rejects.
export async function readMobileNativeChatItem(
  source: MobileNativeChatVisualSource,
  itemId: string
): Promise<AgentJournalRenderItem | null> {
  const response = await nativeChatItemRead.request(
    source.client,
    { sessionId: source.sessionId, itemId },
    { timeoutMs: READ_TIMEOUT_MS, budgetSpansConnect: true }
  )
  const reply = nativeChatItemRead.interpret(response)
  if (reply === null) {
    throw new Error('The host could not read this item.')
  }
  return reply.item
}
