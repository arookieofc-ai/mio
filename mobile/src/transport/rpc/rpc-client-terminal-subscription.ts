import { buildNativeChatUnsubscribe } from '../../../../src/shared/native-chat/transcript/streaming/native-chat-stream-unsubscribe'

type MutableStreamRequest = {
  method: string
  params: unknown
}

export function updateTerminalSubscriptionViewport(
  streams: Iterable<MutableStreamRequest>,
  terminal: string,
  viewport: { cols: number; rows: number }
): void {
  for (const stream of streams) {
    if (
      stream.method !== 'terminal.subscribe' ||
      !stream.params ||
      typeof stream.params !== 'object'
    ) {
      continue
    }
    if (!('terminal' in stream.params) || stream.params.terminal !== terminal) {
      continue
    }
    stream.params = {
      ...stream.params,
      viewport
    }
  }
}

// Centralize method-specific unsubscribe echoes for explicit host teardown; return null when none is needed.
export function buildStreamUnsubscribe(
  method: string | undefined,
  params: unknown,
  requestId?: string
): { method: string; params: Record<string, unknown> } | null {
  if (!params || typeof params !== 'object') {
    return null
  }
  if (method === 'session.tabs.subscribe') {
    const worktree = 'worktree' in params ? params.worktree : undefined
    return typeof worktree === 'string'
      ? {
          method: 'session.tabs.unsubscribe',
          params: { worktree, ...(requestId ? { subscriptionId: requestId } : {}) }
        }
      : null
  }
  if (method === 'agentSession.subscribe') {
    const sessionId = 'sessionId' in params ? params.sessionId : undefined
    // The host keys each transcript stream by its frame id; without it every stream of the
    // session on this socket would end.
    return typeof sessionId === 'string' && requestId
      ? { method: 'agentSession.unsubscribe', params: { sessionId, subscriptionId: requestId } }
      : null
  }
  if (
    method === 'orchestration.workerApprovalsSubscribe' ||
    method === 'orchestration.workerDockSubscribe'
  ) {
    // The host names each stream by the request that opened it; this release ends either kind.
    return requestId
      ? {
          method: 'orchestration.workerApprovalsUnsubscribe',
          params: { subscriptionId: requestId }
        }
      : null
  }
  if (method === 'nativeChat.subscribe') {
    const subscriptionId = 'subscriptionId' in params ? params.subscriptionId : undefined
    if (typeof subscriptionId === 'string') {
      return { method: 'nativeChat.unsubscribe', params: { subscriptionId } }
    }
    // Backward compatibility for callers that predate explicit cleanup tokens.
    const agent = 'agent' in params ? params.agent : undefined
    const sessionId = 'sessionId' in params ? params.sessionId : undefined
    return typeof agent === 'string' && typeof sessionId === 'string'
      ? buildNativeChatUnsubscribe(agent, sessionId)
      : null
  }
  return null
}

/** Direct-connection unsubscribe for the stream opened by `requestId`, or null when none is required. */
export function buildRequestStreamUnsubscribe(
  method: string | undefined,
  params: unknown,
  requestId: string
): { method: string; params: Record<string, unknown> } | null {
  if (method !== 'terminal.subscribe') {
    return buildStreamUnsubscribe(method, params, requestId)
  }
  const unsubscribeParams = buildTerminalUnsubscribeParams(params)
  // Why: `requestId` names this exact request; hosts that predate it strip it and use the slot.
  return unsubscribeParams
    ? { method: 'terminal.unsubscribe', params: { ...unsubscribeParams, requestId } }
    : null
}

export function buildTerminalUnsubscribeParams(
  params: unknown
): { subscriptionId: string; client?: { id: string } } | null {
  if (!params || typeof params !== 'object') {
    return null
  }
  const terminal = 'terminal' in params ? params.terminal : undefined
  if (typeof terminal !== 'string') {
    return null
  }
  const client = 'client' in params ? params.client : undefined
  const clientId =
    client && typeof client === 'object' && 'id' in client && typeof client.id === 'string'
      ? client.id
      : undefined
  return {
    subscriptionId: clientId ? `${terminal}:${clientId}` : terminal,
    ...(clientId ? { client: { id: clientId } } : {})
  }
}
