import type { CommandSpec } from '../discovery/command-spec'
import { localCommand } from './local-command'

export const VM_ENV_COMMAND_SPECS: CommandSpec[] = [
  localCommand('vm env doctor [--path <worktree>] [--run-setup]', {
    summary: 'Check that this environment can run agents on the workspace',
    notes: [
      'Runs on the machine you call it from, against the checkout at --path (default: the current directory).',
      'Checks required CLIs (git plus what the repo manifests imply), coding-agent CLIs and their sign-in, that the Git remote is reachable and a dry-run push is authorized, the mio.yaml setup script, and free disk space.',
      'Without --run-setup it only reports whether setup has run here. --run-setup runs scripts.setup again and fails on a nonzero exit; it can take minutes and changes the checkout like a normal setup run.',
      'Exits 1 when any check fails. Warnings keep ok: true, so read every check before calling the environment clean.'
    ],
    examples: [
      'mio vm env doctor',
      'mio vm env doctor --json',
      'mio vm env doctor --path /workspace/repo --run-setup --json'
    ]
  })
]
