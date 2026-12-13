import { defineMethod, defineStreamingMethod } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'

let agentAwakeSubscriptionSeq = 0

export const AGENT_AWAKE_METHODS = [
  defineMethod({
    name: 'agentAwake.getStatus',
    permission: 'workspace',
    params: null,
    handler: async (_params, { runtime }) => runtime.requireAgentAwakeService().getStatus()
  }),
  defineStreamingMethod({
    name: 'agentAwake.subscribeStatus',
    permission: 'workspace',
    params: null,
    handler: async (_params, ctx, emit) => {
      const subscriptionId = `agentAwake-${ctx.connectionId ?? 'inproc'}-${ctx.requestId ?? ++agentAwakeSubscriptionSeq}`
      let dispose = (): void => {}
      const stream = bindStructuredAgentSessionStream(ctx, subscriptionId, () => dispose())
      if (stream.isClosed()) {
        return
      }
      const service = ctx.runtime.requireAgentAwakeService()
      dispose = service.subscribe((status) => {
        if (!stream.isClosed()) {
          emit(status)
        }
      })
      emit(service.getStatus())
    }
  })
]
