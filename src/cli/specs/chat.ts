import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const CHAT_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('chat rename [--session <id>] --name <text>', {
    summary: 'Rename a chat tab',
    notes: [
      '--session takes the chat session id `mio agent launch` prints. Run inside a chat, it defaults to that chat; with --environment it is required.',
      'The name shows in the tab, the sidebar, Session History and on paired phones, the same as renaming the tab by hand.'
    ],
    examples: [
      'mio chat rename --name "Migrate auth to OAuth"',
      'mio chat rename --session <sessionId> --name "Release notes" --json'
    ]
  })
]
