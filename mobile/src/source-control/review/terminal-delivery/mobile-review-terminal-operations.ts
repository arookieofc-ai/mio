import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import {
  reviewCreatedTerminalSchema,
  reviewTerminalSendAcceptedSchema,
  reviewTerminalTabsSchema
} from './review-terminal-reply-schema'

// Require a readable terminal handle: an accepted create alone cannot address the following prompt send.
export const reviewTerminalCreateRun = deferredRpc.requireResultOrThrowMessage({
  name: 'session.create-review-terminal',
  method: 'session.tabs.createTerminal',
  read: rpcResultVariant('created-terminal-tab', reviewCreatedTerminalSchema)
})

// An accepted send may still report a locked terminal; preserve that distinction from RPC refusal.
export const reviewTerminalSendRun = deferredRpc.requireResultOrThrowMessage({
  name: 'terminal.send-review-prompt',
  method: 'terminal.send',
  read: rpcResultVariant('terminal-send-accepted', reviewTerminalSendAcceptedSchema)
})

// This reader needs sendable terminal tabs; file-only and whole-snapshot readers cannot replace it.
export const reviewTerminalListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'session.review-terminal-list',
  method: 'session.tabs.list',
  read: rpcResultVariant('review-terminal-tabs', reviewTerminalTabsSchema)
})
