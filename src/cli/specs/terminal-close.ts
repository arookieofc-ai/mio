import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const TERMINAL_CLOSE_COMMAND_SPEC: CommandSpec = commandSpec(
  'terminal close ([--terminal <handle>] [--tab] | --worktree <selector> --all)',
  {
    destructive: true,
    summary: 'Close one terminal, its whole tab, or every terminal in a workspace',
    notes: [
      'Without --all, closes one terminal pane/session; add --tab to close its whole tab.',
      'With --worktree <selector> --all, stops every terminal process owned by that workspace and durably removes its terminal tabs, layouts, and resume records.',
      'Use workspace Sleep when the terminals and agent sessions should resume later.'
    ],
    examples: [
      'mio terminal close --terminal term_abc123',
      'mio terminal close --terminal term_abc123 --tab --json',
      'mio terminal close --worktree active --all --json'
    ]
  }
)
