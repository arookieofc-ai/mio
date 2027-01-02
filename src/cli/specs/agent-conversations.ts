import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const AGENT_CONVERSATION_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('agent list [--worktree <selector>] [--state <state>]', {
    summary: 'List agents, chats and terminals, with their Mio session IDs',
    notes: [
      "Lists agents in this Mio host's workspaces: chats and terminal agents alike, each with its `mio_session_id:` ID. A terminal agent shows no ID until it first reports to Mio.",
      'A chat keeps its ID across /clear; a terminal agent gets a new one when /clear starts a new conversation.',
      '--state keeps agents in one state: working, blocked, waiting or done.',
      'To see which agent CLIs are installed and can be launched, use `mio agent installed`.',
      'Agents on other hosts are not listed here; the output names those hosts and the `--environment` that lists them.',
      'A finished terminal agent stays listed as done while asleep, even after Mio restarts, unless it was reopened and slept again before doing anything new. An agent put to sleep mid-turn is not listed. After reopening, a terminal agent reappears only once it reports to Mio (for Codex, on its next turn). `mio agent read <id>` still reads it, except a sleeping WSL agent on Windows.'
    ],
    examples: ['mio agent list --json', 'mio agent list --worktree active --state working']
  }),
  commandSpec('agent show <id>', {
    summary: 'Show where an agent is, by its Mio session ID',
    positionalArgs: ['id'],
    notes: [
      '<id> is the `mio_session_id:` ID from `mio agent list` or Copy ID > Mio Session ID in its right-click menu.',
      'An agent resumed in two panes shows both; one that is closed shows none. A listed sleeping terminal agent shows its last state and where it wakes when its workspace is reopened.'
    ],
    examples: ['mio agent show mio_session_id:3540ecf3-47c3-4876-b825-81bf5d6b3595 --json']
  }),
  commandSpec('agent read <id> [--limit <n>]', {
    summary: 'Read what an agent said, by its Mio session ID',
    positionalArgs: ['id'],
    notes: [
      "Reads the conversation, not a terminal screen: a chat's history, or a terminal agent's own transcript. The agent need not be running, and reading never starts it.",
      '--limit is the number of newest entries (default 20, at most 100).',
      'The output can start with a state for the latest turn this history records: `working` means it shows an unfinished turn, so its reply may not be there yet. A terminal agent that exited mid-turn may keep reading `working`; check `mio agent show`. No state means unknown, never done. `mio agent list` and `show` report the last state known to Mio, which may differ.',
      'A terminal agent can be read while Mio knows where its transcript is: while it is open, or asleep in a workspace. On Windows, a sleeping agent that ran in WSL can be read once its tab is reopened.'
    ],
    examples: [
      'mio agent read mio_session_id:3540ecf3-47c3-4876-b825-81bf5d6b3595 --limit 10',
      'mio agent read mio_session_id:3540ecf3-47c3-4876-b825-81bf5d6b3595 --json'
    ]
  })
]
