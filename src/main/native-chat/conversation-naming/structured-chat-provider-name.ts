import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredChatNamingDeps } from './structured-chat-naming-types'
import { normalizeAgentSessionConversationName } from '../../../shared/agent-session/conversation-naming/agent-session-conversation-name'

type ProviderNameDeps = Pick<
  StructuredChatNamingDeps,
  'getSettings' | 'isBotHomeChat' | 'isWorkerChat' | 'workerTaskTitle'
>

export function resolveStructuredChatProviderName(
  record: AgentSessionRecord,
  name: string,
  deps: ProviderNameDeps
): string | null {
  const normalized = normalizeAgentSessionConversationName(name)
  if (
    !normalized ||
    deps.getSettings().nativeChatAutoName === false ||
    record.conversationNameSource === 'user' ||
    deps.isBotHomeChat?.(record) === true ||
    deps.isWorkerChat?.(record) === true ||
    (!record.providerContextBoundary && deps.workerTaskTitle(record))
  ) {
    return null
  }
  return normalized
}
