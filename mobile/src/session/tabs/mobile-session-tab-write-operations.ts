import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { sessionCreatedTerminalTabSchema } from '../../terminal/session/mobile-session-terminal-reply-schema'
import { sessionTabCloseReplySchema } from './mobile-session-tab-write-reply-schema'
import { sessionWriteUnreadReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Require a readable tab/id before adopting a create into the strip; preserve host refusal text for the user. Review-only creates instead need a handle to send to.
export const sessionTabCreateTerminal = deferredRpc.requireResultOrThrowMessage({
  name: 'session.tabs-create-terminal',
  method: 'session.tabs.createTerminal',
  read: rpcResultVariant('created-terminal-tab', sessionCreatedTerminalTabSchema)
})

export const sessionTabClose = deferredRpc.successOrSkip({
  name: 'session.tabs-close',
  method: 'session.tabs.close',
  read: rpcResultVariant('session-tab-closed', sessionTabCloseReplySchema)
})

export const sessionTabActivate = deferredRpc.successOrSkip({
  name: 'session.tabs-activate',
  method: 'session.tabs.activate',
  read: rpcResultVariant('session-tab-activated', sessionWriteUnreadReplySchema)
})
