import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const ORCHESTRATION_GATE_COMMAND_SPECS: CommandSpec[] = [
  commandSpec(
    'orchestration gate-create --task <task_id> --question <text> [--options <json_array>] [--from <handle>] [--retry-request <id>]',
    { summary: 'Create a decision gate blocking a task', identityFlagRoles: { from: 'caller' } }
  ),
  commandSpec(
    'orchestration gate-resolve --id <gate_id> --resolution <text> [--from <handle>] [--retry-request <id>]',
    { summary: 'Resolve a pending decision gate', identityFlagRoles: { from: 'caller' } }
  ),
  commandSpec(
    'orchestration gate-list [--task <task_id>] [--status <status>] [--run <run_id>] [--from <handle>]',
    {
      summary: 'List decision gates',
      identityFlagRoles: { from: 'caller' },
      notes: [
        '--run inspects a named Run without binding; otherwise gates are scoped to the caller.'
      ]
    }
  )
]
