import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

export const MCP_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['mcp', 'editor'],
    summary: 'Serve get_editor_context over stdio with editor approval',
    usage: 'mio mcp editor [--worktree <selector>]',
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'worktree'],
    notes: [
      'The tool requests one of selection, files or diagnostics in the chosen workspace. Enable context requests in the editor first.',
      'You can allow identical requests from this session for five minutes. Changes require a new approval.',
      'Remote hosts require an explicit --worktree. The server keeps its first resolved workspace until restarted.'
    ]
  },
  {
    path: ['mcp', 'task-debug'],
    summary: 'Serve the OpenIDEA debug controls delegated to this worker',
    usage: 'mio mcp task-debug [--dispatch <dispatchId>]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'dispatch']
  },
  {
    path: ['mcp', 'connect'],
    summary: "Run one of this host's MCP servers over stdio for an agent's own MCP config",
    usage: 'mio mcp connect <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Mio writes it into Grok's, Cursor's and Droid's MCP files; nobody types it.
    hidden: true
  },
  {
    path: ['mcp', 'exec'],
    summary: "Start one of this host's command MCP servers with its saved environment",
    usage: 'mio mcp exec <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Mio writes it into an agent terminal's MCP config for a server with saved env; nobody types it.
    hidden: true
  },
  {
    path: ['mcp', 'env'],
    summary: "Print a command MCP server's saved environment for a WSL terminal's wrapper",
    usage: 'mio mcp env <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Mio's WSL wrapper reads its NUL-separated output from a pipe; nobody types it.
    hidden: true
  }
]
