import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { sessionForwardedReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Leave replies raw until the controller’s generation, barrier and application-revision guards pass.
export const sessionTabsListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'session.tabs-list',
  method: 'session.tabs.list',
  read: rpcResultVariant('session-tabs-snapshot', sessionForwardedReplySchema)
})
