import { randomUUID } from 'node:crypto'
import type {
  AgentSessionLoopResult,
  AgentSessionLoopStreamEvent
} from '../../../../../../shared/agent-session/session-loops/agent-session-loop-types'
import {
  AgentSessionLoopParams,
  AgentSessionLoopSubscribeParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-loop-params'
import { defineMethod, defineStreamingMethod } from '../../../core'
import {
  requireInstalledStructuredHost,
  requireStructuredCapability
} from '../creation/structured-agent-session-gate'
import { bindStructuredAgentSessionStream } from '../subscriptions/structured-agent-session-status-stream'
import { getStructuredSessionLoopManager } from '../../../../../native-chat/agent-session-wire/loops/structured-agent-session-loop-wiring'

export const STRUCTURED_AGENT_SESSION_LOOP_METHODS = [
  defineMethod({
    name: 'agentSession.loop',
    permission: 'workspace',
    params: AgentSessionLoopParams,
    handler: async ({ sessionId, operation }, ctx): Promise<AgentSessionLoopResult> => {
      requireStructuredCapability(ctx)
      const host = await requireInstalledStructuredHost(ctx, sessionId)
      return getStructuredSessionLoopManager(host).execute(sessionId, operation)
    }
  }),
  defineStreamingMethod({
    name: 'agentSession.subscribeLoops',
    permission: 'workspace',
    params: AgentSessionLoopSubscribeParams,
    handler: async ({ sessionId }, ctx, emit) => {
      requireStructuredCapability(ctx)
      const host = await requireInstalledStructuredHost(ctx, sessionId)
      const subscriptionId = `agentSession.loops:${ctx.connectionId ?? 'local'}:${sessionId}:${randomUUID()}`
      let dispose = (): void => {}
      const stream = bindStructuredAgentSessionStream(ctx, subscriptionId, () => dispose())
      if (stream.isClosed()) {
        return
      }
      dispose = getStructuredSessionLoopManager(host).subscribe(sessionId, (loops) => {
        if (stream.isClosed()) {
          return
        }
        const event: AgentSessionLoopStreamEvent = { type: 'loops', sessionId, loops }
        emit(event)
      })
      if (stream.isClosed()) {
        dispose()
      }
    }
  })
]
