import { prefixRpcMethodGroup } from '../lazy-rpc-method-group'

export const LAZY_AGENT_ACTIVITY_RPC_METHOD_GROUP = prefixRpcMethodGroup(
  ['agentActivity.'],
  async () => (await import('./workspaces/agent-activity-methods')).AGENT_ACTIVITY_METHODS
)
