import { commandKeys } from '../discovery/command-spec'
import { ENVIRONMENT_COMMAND_SPECS } from '../specs/environment'
import { MANAGED_SERVER_COMMAND_SPECS } from '../specs/managed-server'
import type { HandlerGroup } from '../dispatch/handler-group-manifest'

// The machines Mio reaches: saved hosts and paired environments, the Mio servers it manages on
// them, and recipe VMs.
export const HOST_HANDLER_GROUPS: readonly HandlerGroup[] = [
  {
    name: 'environment',
    keys: commandKeys(ENVIRONMENT_COMMAND_SPECS),
    load: async () => (await import('./environment.js')).ENVIRONMENT_HANDLERS
  },
  {
    name: 'managed-server',
    keys: commandKeys(MANAGED_SERVER_COMMAND_SPECS),
    load: async () => (await import('./managed-server.js')).MANAGED_SERVER_HANDLERS
  },
  {
    name: 'vm',
    keys: ['vm recipe doctor'],
    load: async () => (await import('./vm.js')).VM_HANDLERS
  },
  {
    name: 'vm-env',
    keys: ['vm env doctor'],
    load: async () => (await import('./vm-env.js')).VM_ENV_HANDLERS
  }
]
