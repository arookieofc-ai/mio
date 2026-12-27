import { prefixRpcMethodGroup } from '../lazy-rpc-method-group'

export const LAZY_ATTENTION_RPC_METHOD_GROUP = prefixRpcMethodGroup(
  ['attention.'],
  async () => (await import('./attention/attention')).ATTENTION_METHODS
)
