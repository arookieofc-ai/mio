import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const PORTS_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('ports [--worktree <selector>] [--all]', {
    summary: 'List the listening ports Mio detected for a workspace',
    notes: [
      'Defaults to the Mio workspace that contains the current directory.',
      'Scans the host the workspace runs on and lists the ports Mio tied to it, by process working directory (match=cwd) or command line (match=command).',
      '--all lists every listener found on that host, including other workspaces and processes Mio could not tie to one. A native folder workspace needs --all, because Mio does not tie ports to folders.',
      'url is the address the dev server printed in a Mio terminal; it is missing when Mio did not see one.'
    ],
    examples: [
      'mio ports',
      'mio ports --worktree branch:feature/login --json',
      'mio ports --all',
      "mio ports --json | jq -r '.result.ports[0].advertisedUrl'"
    ]
  })
]
