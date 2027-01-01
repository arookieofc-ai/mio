import type { CommandSpec } from '../discovery/command-spec'
import { localCommand } from './local-command'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

export const AGENT_HOOK_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['agent', 'hooks', 'prepare-codex'],
    summary: "Prepare a WSL pane's Mio-managed Codex home before a shell launch",
    usage: 'mio agent hooks prepare-codex',
    allowedFlags: [...LOCAL_COMMAND_FLAGS]
  },
  localCommand('agent hooks status', {
    summary: 'Show whether Mio-managed agent status hooks are enabled',
    examples: ['mio agent hooks status', 'mio agent hooks status --json']
  }),
  localCommand('agent hooks off', {
    summary: 'Disable Mio-managed agent status hooks and remove local hook entries',
    examples: ['mio agent hooks off']
  }),
  localCommand('agent hooks on', {
    summary: 'Enable Mio-managed agent status hooks',
    examples: ['mio agent hooks on']
  })
]
