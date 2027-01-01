// Do not gate queued-card actions on queued-messages.v2: hosts without it still publish unsent cards. Older pre-queue/edit hosts lack the methods.

import { workspaceMethod } from '../../method-by-permission'
import type { RpcContext } from '../../../core'
import type { StructuredAgentSessionCaller } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import {
  requireStructuredSessionHost as requireSessionHost,
  requireStructuredCleanupHost,
  structuredCallerFor as callerFor
} from '../creation/structured-agent-session-gate'
import { clientReadsStructuredSessionAgent } from '../structured-agent-session-policy'
import {
  QueuedMessageActionParams,
  QueuedMessagesResumeParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { QueuedMessagesSendAllParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import {
  QueuedMessageMoveParams,
  QueuedMessageUpdateParams,
  QueuedMessageEditHoldParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'
import { typedByOf } from '../../../callers/rpc-caller-typed-by'
import { readsQueuedImageCards } from '../attachments/structured-agent-session-queued-image-capability'

function sendCallerFor(ctx: RpcContext): StructuredAgentSessionCaller {
  return { ...callerFor(ctx), readsAgent: (agent) => clientReadsStructuredSessionAgent(ctx, agent) }
}

export const STRUCTURED_AGENT_SESSION_QUEUED_METHODS = [
  workspaceMethod(
    'agentSession.queuedMessageUpdate',
    QueuedMessageUpdateParams,
    async (params, ctx) => {
      // A changed card is the editor's words now: it posts as whoever typed the edit.
      const typedBy = typedByOf(ctx)
      return requireSessionHost(ctx, params.envelope.sessionId).queuedMessageUpdate(
        callerFor(ctx),
        {
          ...params,
          ...(typedBy ? { typedBy } : {}),
          queuedImageCards: readsQueuedImageCards(ctx)
        }
      )
    }
  ),
  workspaceMethod(
    'agentSession.queuedMessageEditHold',
    QueuedMessageEditHoldParams,
    async (params, ctx) => {
      // Releasing a lease is cleanup: no admission condition may strand it until its deadline.
      const host =
        params.action === 'release'
          ? requireStructuredCleanupHost(ctx)
          : requireSessionHost(ctx, params.sessionId)
      return host.queuedMessageEditHold(callerFor(ctx), params)
    }
  ),
  workspaceMethod(
    'agentSession.queuedMessageSend',
    QueuedMessageActionParams,
    async (params, ctx) =>
      requireSessionHost(ctx, params.envelope.sessionId).queuedMessageSend(
        sendCallerFor(ctx),
        params
      )
  ),
  workspaceMethod(
    'agentSession.queuedMessagesSendAll',
    QueuedMessagesSendAllParams,
    async (params, ctx) =>
      requireSessionHost(ctx, params.envelope.sessionId).queuedMessagesSendAll(
        sendCallerFor(ctx),
        params
      )
  ),
  workspaceMethod(
    'agentSession.queuedMessageDelete',
    QueuedMessageActionParams,
    async (params, ctx) =>
      requireSessionHost(ctx, params.envelope.sessionId).queuedMessageDelete(callerFor(ctx), params)
  ),
  workspaceMethod('agentSession.queuedMessageMove', QueuedMessageMoveParams, async (params, ctx) =>
    requireSessionHost(ctx, params.envelope.sessionId).queuedMessageMove(callerFor(ctx), params)
  ),
  workspaceMethod(
    'agentSession.queuedMessagesResume',
    QueuedMessagesResumeParams,
    async (params, ctx) =>
      requireSessionHost(ctx, params.envelope.sessionId).queuedMessagesResume(
        callerFor(ctx),
        params
      )
  )
]
