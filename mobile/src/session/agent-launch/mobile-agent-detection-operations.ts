import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { detectedAgentsSchema, refreshedAgentsSchema } from './mobile-agent-detection-reply-schema'

// Launch detection surfaces host refusals; advisory task-drawer readers intentionally skip them.
export const preflightDetectAgentsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'preflight.detect-agents',
  method: 'preflight.detectAgents',
  read: rpcResultVariant('detected-agents', detectedAgentsSchema)
})

export const preflightRefreshAgentsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'preflight.refresh-agents',
  method: 'preflight.refreshAgents',
  read: rpcResultVariant('refreshed-agents', refreshedAgentsSchema)
})

export const preflightDetectRemoteAgentsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'preflight.detect-remote-agents',
  method: 'preflight.detectRemoteAgents',
  read: rpcResultVariant('detected-agents', detectedAgentsSchema)
})
