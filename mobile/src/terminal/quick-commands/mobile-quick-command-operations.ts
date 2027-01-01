import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { terminalQuickCommandsSchema } from './mobile-quick-command-reply-schema'

export const quickCommandsReader = rpcResultVariant(
  'terminal-quick-commands',
  terminalQuickCommandsSchema
)

// Load/save share the canonical parser; malformed lists remain null so they cannot erase host commands as an empty list.
export const quickCommandsRead = deferredRpc.requireResultOrThrowMessage({
  name: 'settings.quick-commands-read',
  method: 'settings.getTerminalQuickCommands',
  read: quickCommandsReader
})

export const quickCommandsWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'settings.quick-commands-write',
  method: 'settings.updateTerminalQuickCommands',
  read: quickCommandsReader
})
