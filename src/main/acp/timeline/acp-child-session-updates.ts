import type { AcpChildSessionReport } from '../acp-dialects/acp-dialect'
import type { SessionNotification } from '../generated/acp-protocol.generated'
import type { ParsedAcpSubagentUpdate } from './acp-subagent-update'

export function scopeAcpChildUpdate(
  childId: string,
  update: SessionNotification['update']
): SessionNotification['update'] {
  if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
    return { ...update, toolCallId: `${childId}:${update.toolCallId}` }
  }
  if (
    (update.sessionUpdate === 'agent_message_chunk' ||
      update.sessionUpdate === 'agent_thought_chunk') &&
    update.messageId
  ) {
    return { ...update, messageId: `${childId}:${update.messageId}` }
  }
  return update
}

export function announcedAcpChildReport(
  update: ParsedAcpSubagentUpdate,
  rootSessionId: string,
  hasParent: (id: string) => boolean,
  hasChild: (id: string) => boolean,
  childEnded: (id: string) => boolean
): AcpChildSessionReport | undefined {
  const { outerSessionId, childSessionId, label, state, error } = update
  if (childSessionId === rootSessionId || childSessionId === outerSessionId) {
    return undefined
  }
  const parentAgentId =
    outerSessionId === rootSessionId ? undefined : hasParent(outerSessionId) ? outerSessionId : null
  if (parentAgentId === null) {
    return undefined
  }
  const known = hasChild(childSessionId)
  const started = state === 'working' && (!known || childEnded(childSessionId))
  return {
    rootSessionId,
    agentId: childSessionId,
    ...(parentAgentId ? { parentAgentId } : {}),
    ...(label ? { label } : {}),
    ...(state ? { state } : {}),
    ...(started ? { started: true as const } : {}),
    ...(error ? { error } : {})
  }
}
