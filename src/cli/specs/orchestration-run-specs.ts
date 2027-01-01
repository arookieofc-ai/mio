import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const ORCHESTRATION_RUN_COMMAND_SPECS: CommandSpec[] = [
  commandSpec(
    'orchestration run-create --objective <text> [--from <handle>] [--retry-request <id>]',
    {
      summary: 'Create and bind a lightweight orchestration Run',
      identityFlagRoles: { from: 'caller' },
      notes: [
        'A Run is a namespace and home inbox. It never schedules or places workers. worker-start --spec creates one when none is bound; use run-create for Task graphs or a new goal.',
        '--retry-request is only for exact recovery after an unknown mutation result.'
      ]
    }
  ),
  commandSpec(
    'orchestration run-use --id <run_id> [--from <handle>] [--takeover-legacy] [--retry-request <id>]',
    {
      summary: 'Resume coordinating a Run',
      identityFlagRoles: { from: 'caller' },
      notes: [
        'A worker cannot bind its own or ancestor Run or use --takeover-legacy. --takeover-legacy must run in the live coordinator agent terminal it binds; it preserves existing worker assignments.'
      ]
    }
  ),
  commandSpec('orchestration run-current [--from <handle>]', {
    summary: 'Show the Run bound to this coordinator',
    identityFlagRoles: { from: 'caller' }
  }),
  commandSpec('orchestration run-list [--limit <n>] [--cursor <cursor>]', {
    summary: 'List lightweight orchestration Runs'
  }),
  commandSpec('orchestration run-show --id <run_id> [--removed] [--cursor <cursor>]', {
    summary: 'Show one lightweight orchestration Run'
  })
]
