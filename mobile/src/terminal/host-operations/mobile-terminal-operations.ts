import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  terminalAutoRestoreFitSchema,
  terminalBufferClearedSchema,
  terminalSendAcceptedSchema,
  terminalInputSessionSchema,
  terminalProcessInspectionSchema,
  terminalViewportUpdatedSchema
} from './terminal-reply-schema'
import { sessionWriteUnreadReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

// All terminal writers share object-result-or-null; changing it would change lost-ack handling for every input surface.
export const terminalInputSend = deferredRpc.objectOrNull({
  name: 'terminal.input-send',
  method: 'terminal.send',
  read: rpcResultVariant('terminal-send-accepted', terminalSendAcceptedSchema)
})

export const terminalInputSessionOpen = deferredRpc.objectOrNull({
  name: 'terminal.input-session-open',
  method: 'terminal.openInputSession',
  read: rpcResultVariant('terminal-input-session', terminalInputSessionSchema)
})

// Inspect raw refusal code to detect unsupported in-place viewport updates.
export const terminalViewportUpdate = deferredRpc.objectOrNull({
  name: 'terminal.viewport-update',
  method: 'terminal.updateViewport',
  read: rpcResultVariant('terminal-viewport-updated', terminalViewportUpdatedSchema)
})

export const terminalAutoRestoreFitRead = deferredRpc.objectOrNull({
  name: 'terminal.auto-restore-fit-read',
  method: 'terminal.getAutoRestoreFit',
  read: rpcResultVariant('terminal-auto-restore-fit', terminalAutoRestoreFitSchema)
})

export const terminalAutoRestoreFitSave = deferredRpc.objectOrNull({
  name: 'terminal.auto-restore-fit-save',
  method: 'terminal.setAutoRestoreFit',
  read: rpcResultVariant('terminal-auto-restore-fit', terminalAutoRestoreFitSchema)
})

/** A clear is successful only when the host confirms its buffer was cleared. */
export const terminalBufferClear = deferredRpc.objectOrNull({
  name: 'terminal.clear-buffer',
  method: 'terminal.clearBuffer',
  read: rpcResultVariant('terminal-buffer-cleared', terminalBufferClearedSchema)
})

// Read-only process evidence for one terminal; a refusal or odd reply proves nothing.
export const terminalProcessInspect = deferredRpc.objectOrNull({
  name: 'terminal.inspect-process',
  method: 'terminal.inspectProcess',
  read: rpcResultVariant('terminal-process-inspection', terminalProcessInspectionSchema)
})

// Waits for a terminal's exit; only settling matters, so the reply stays unread.
export const terminalExitWait = deferredRpc.successOrSkip({
  name: 'terminal.exit-wait',
  method: 'terminal.wait',
  read: rpcResultVariant('terminal-exit-waited', sessionWriteUnreadReplySchema)
})
