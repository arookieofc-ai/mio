import { commandKeys } from '../discovery/command-spec'
import { LINEAR_COMMAND_SPECS } from '../specs/linear'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const LINEAR_HANDLER_GROUP: HandlerGroup = {
  name: 'linear',
  keys: commandKeys(LINEAR_COMMAND_SPECS),
  load: async () => (await import('./linear.js')).LINEAR_HANDLERS
}
