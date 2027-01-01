import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

const HOST_NOTE =
  'Runs on the Mio that owns the repos: this computer by default, or a paired server with --environment or --pairing-code. Rules are set in Mio settings; these commands never change them.'

export const WORKSPACE_CLEANUP_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('workspace cleanup preview', {
    summary: 'Show what the cleanup rules would remove now, and why the rest stay',
    notes: [
      HOST_NOTE,
      'Removes nothing. Text output hides workspaces no rule watches (main workspaces, folder projects, projects with cleanup off); --json prints every row the host returned.'
    ],
    examples: ['mio workspace cleanup preview', 'mio workspace cleanup preview --json']
  }),
  commandSpec('workspace cleanup run', {
    destructive: true,
    summary: 'Run the cleanup rules now and print what was removed, kept and failed',
    notes: [
      HOST_NOTE,
      'Each workspace is checked again right before it is removed, and nothing is forced. If a run is already going, this waits for it and prints its result.',
      'With no rule on, nothing is removed.'
    ],
    examples: ['mio workspace cleanup run', 'mio workspace cleanup run --json']
  }),
  commandSpec('workspace cleanup report', {
    summary: 'Show the last cleanup runs and when the next one is due',
    notes: [HOST_NOTE],
    examples: ['mio workspace cleanup report', 'mio workspace cleanup report --json']
  })
]
