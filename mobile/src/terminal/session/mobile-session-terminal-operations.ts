import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  terminalComposerDraftSchema,
  terminalSendAcceptedSchema
} from '../host-operations/terminal-reply-schema'
import { sessionTerminalInventorySchema } from './mobile-session-terminal-reply-schema'
import { sessionWriteUnreadReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

export const nativeChatTerminalDraftRead = deferredRpc.successOrSkip({
  name: 'terminal.native-chat-draft',
  method: 'terminal.read',
  read: rpcResultVariant('terminal-composer-draft', terminalComposerDraftSchema)
})

// Skip refused inventories as no news; an empty list would erase the existing strip.
export const sessionTerminalListRead = deferredRpc.successOrSkip({
  method: 'terminal.list',
  read: rpcResultVariant('terminal-inventory', sessionTerminalInventorySchema)
})

// Keep chat writes distinct from query/accessory responders: losing a reply here means unknown delivery and forbids automatic retry.
export const nativeChatTerminalWrite = deferredRpc.objectOrNull({
  name: 'terminal.native-chat-write',
  method: 'terminal.send',
  read: rpcResultVariant('terminal-send-accepted', terminalSendAcceptedSchema)
})

// Display-mode replies are unread; resize arrives on the existing subscription, and only transport rejection reaches the caller.
export const terminalDisplayModeSet = deferredRpc.successOrSkip({
  name: 'terminal.set-display-mode-or-skip',
  method: 'terminal.setDisplayMode',
  read: rpcResultVariant('terminal-display-mode-set', sessionWriteUnreadReplySchema)
})

export const sessionTerminalRename = deferredRpc.successOrSkip({
  method: 'terminal.rename',
  read: rpcResultVariant('terminal-renamed', sessionWriteUnreadReplySchema)
})

export const sessionTerminalClose = deferredRpc.successOrSkip({
  method: 'terminal.close',
  read: rpcResultVariant('terminal-closed', sessionWriteUnreadReplySchema)
})

// Cutover retry reads raw acceptance/error codes before returning focus/activation replies to callers.
export const sessionTerminalFocus = deferredRpc.successOrSkip({
  method: 'terminal.focus',
  read: rpcResultVariant('terminal-focused', sessionWriteUnreadReplySchema)
})
