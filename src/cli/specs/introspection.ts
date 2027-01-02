import type { CommandSpec } from '../discovery/command-spec'
import { localCommand } from './local-command'

export const INTROSPECTION_COMMAND_SPECS: CommandSpec[] = [
  localCommand('agent-context', {
    summary: 'Print the machine-readable command schema for agents',
    notes: [
      'Pure local read of the command registry — works without a running Mio app, so it is safe over SSH and in headless contexts.'
    ],
    examples: ['mio agent-context --json']
  })
]
