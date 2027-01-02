import { deferredRpc } from '../../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../../transport/rpc/rpc-operation-result-reader'
import { sessionLaunchUnreadReplySchema } from '../../../../transport/rpc/rpc-uninterpreted-reply-schemas'

export const nativeChatSessionOptionsWrite = deferredRpc.successOrSkip({
  name: 'settings.mutate-native-chat-session-options',
  method: 'settings.mutateNativeChatSessionOptions',
  read: rpcResultVariant('native-chat-session-options-written', sessionLaunchUnreadReplySchema)
})
