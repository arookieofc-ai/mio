import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const DIAGNOSTICS_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('diagnostics memory', {
    summary: 'Collect a memory snapshot for Mio and managed terminals',
    notes: [
      'Runs the same host process sweep used by the Resource Usage popover, so call it when you need a point-in-time diagnostic rather than a cheap heartbeat.'
    ],
    examples: ['mio diagnostics memory --json']
  })
]
