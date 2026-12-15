import {
  agentSessionProviderHandleChainHead,
  type AgentSessionProviderHandleChain
} from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { agentSessionProviderHandleKey } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  nothingExchangedOn,
  type SavedProviderTurnReads
} from '../../native-chat/agent-session-journal/journal-provider-turn-saved'
import type { AcpStructuredLaunch } from './acp-structured-launch-resolution'

export function acpLaunchResume(
  chain: AgentSessionProviderHandleChain,
  savedSession: SavedProviderTurnReads,
  sessionId: string
): AcpStructuredLaunch['resume'] {
  const head = agentSessionProviderHandleChainHead(chain)
  return head
    ? {
        sessionId: head.handle.nativeId,
        key: agentSessionProviderHandleKey(head.handle),
        ...(head.handle.resumeCursor ? { cursor: head.handle.resumeCursor } : {}),
        mayBeUnsaved: async () =>
          head.origin === 'created' &&
          (await nothingExchangedOn(savedSession, sessionId, head.handle.nativeId)),
        lossKeys: chain.flatMap((link) =>
          link.replaces?.reason === 'restore-failed' ? [link.replaces.key] : []
        )
      }
    : null
}
