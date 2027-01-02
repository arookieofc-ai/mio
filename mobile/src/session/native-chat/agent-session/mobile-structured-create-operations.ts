import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import { sessionLaunchUnreadReplySchema } from '../../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Treat malformed support replies as unsupported; inspect raw fields at the caller.
export const structuredAgentSupportProbe = deferredRpc.successOrSkip({
  name: 'agentSession.create-support',
  method: 'agentSession.createSupport',
  read: rpcResultVariant('structured-create-support', sessionLaunchUnreadReplySchema)
})

// Only definitive create refusals permit fallback; malformed/uncertain replies may already have created a session.
export const structuredAgentSessionCreate = deferredRpc.successOrSkip({
  method: 'agentSession.create',
  read: rpcResultVariant('structured-session-created', sessionLaunchUnreadReplySchema)
})
