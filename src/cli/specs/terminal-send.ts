import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const TERMINAL_SEND_COMMAND_SPEC: CommandSpec = commandSpec(
  'terminal send [--terminal <handle>] [--text <text>] [--enter] [--interrupt] [--wait-submit <seconds>] [--retry-request <id>]',
  {
    summary: 'Send input to a live terminal',
    examples: ['mio terminal send --terminal term_123 --text "npm test" --enter --json'],
    notes: [
      'For shells, dev servers, REPLs and your own pane. To message another agent, use mio orchestration send; never type into its input.',
      "Without --enter, --text is written to the PTY verbatim, so control bytes pass through (Bash/Zsh: --text $'\\x1b' for Escape, $'\\x15' for Ctrl+U).",
      'With --enter and without --interrupt, a prompt to a recognized running agent is bracketed-pasted and embedded Escape bytes are made inert.',
      'For a text-plus-Enter agent prompt, the result separates input acceptance from observed submission and turn start.',
      '--wait-submit only observes the accepted prompt for the requested duration; timeout returns the queued/input-accepted receipt and never resends.',
      'After an ambiguous transport failure, reissue the exact command with the reported --retry-request ID. The ID is bound to the prompt payload and exact terminal process incarnation.',
      'Older hosts accept the legacy raw input but report provider old-host and do not offer idempotent retry or submission observation.'
    ]
  }
)
