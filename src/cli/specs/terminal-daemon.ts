import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const TERMINAL_DAEMON_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('terminal-daemon status', {
    summary:
      'Report whether the terminal daemon is running, its process ceiling, and whether it still has its program files',
    notes: [
      'The daemon is reported live, exited, or unverifiable. Mio starts a new daemon with the next terminal after one exits, so exited between a crash and that terminal is expected.',
      'For a live daemon it also reports the terminal process ceiling: on with its limit, or off with the reason.',
      'On Linux AppImage, a daemon started by an earlier Mio can outlive the files it runs from. Mio keeps it so its terminals keep running, but new terminals are not kept across restarts until it is restarted.'
    ],
    examples: ['mio terminal-daemon status --json']
  }),
  commandSpec('terminal-daemon restart --yes', {
    destructive: true,
    summary: 'Restart a terminal daemon whose program files are gone',
    notes: [
      'Restarting ENDS every process running in its terminals. Agents that support resume can be resumed afterwards; shells and other jobs must be started again.',
      'The host re-checks that the daemon is still the one reported by status before stopping it, and refuses otherwise.'
    ],
    examples: ['mio terminal-daemon restart --yes']
  })
]
