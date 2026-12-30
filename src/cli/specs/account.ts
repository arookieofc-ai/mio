import { LOCAL_COMMAND_FLAGS } from '../arguments/args'
import type { CommandSpec } from '../discovery/command-spec'

// Terminal login lets headless hosts manage accounts without the desktop login UI.
export const ACCOUNT_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['account', 'add'],
    summary: 'Add a managed agent account by signing in on this Mio host',
    usage:
      'mio account add [--agent claude|codex|opencode|devin|gemini|copilot|grok] [--label <name>] [--reauthorize <id>] [--integration <id>] [--method <id>] [--answer <key=value>]... [--json]',
    allowedFlags: [
      ...LOCAL_COMMAND_FLAGS,
      'agent',
      'label',
      'reauthorize',
      'integration',
      'method',
      'answer'
    ],
    repeatableFlags: ['answer'],
    notes: [
      'Run this command on the machine hosting the Mio runtime. Sign in with the account you want to add, using a private browser window for a second account.',
      'Claude uses `claude auth login`. Codex uses `codex login --device-auth` so you can finish sign-in on another device.',
      'GitHub Copilot CLI uses `copilot login --device-code`. Grok Build CLI uses `grok login --device-auth`. The new account becomes active for new sessions.',
      'For OpenCode, Devin and Gemini, run this command inside the destination host or WSL distribution.',
      'For Gemini CLI, choose Login with Google, then exit Gemini.',
      'OpenCode 2 uses `opencode auth login --standalone` in private XDG directories. Provide --integration, --method and --answer to sign in non-interactively.',
      'Devin uses browser sign-in on Windows and `devin auth login --force-manual-token-flow` on other hosts.',
      'Save the current Antigravity `agy` login in Mio Settings > AI Provider Accounts.'
    ],
    examples: [
      'mio account add',
      'mio account add --agent codex',
      'mio account add --agent copilot',
      'mio account add --agent grok',
      'mio account add --agent copilot --reauthorize <id>'
    ]
  },
  {
    path: ['account', 'list'],
    summary: 'List managed agent accounts on this Mio host',
    usage:
      'mio account list [--agent claude|codex|opencode|devin|gemini|copilot|grok|antigravity] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'agent'],
    notes: [
      "Lists the accounts on this machine with the ids `mio account select` and `mio account rm` accept. `system` is the provider's own sign-in outside Mio.",
      'Run this command on the host whose accounts you want to see. API configurations carry an (API) marker.'
    ],
    examples: ['mio account list', 'mio account list --agent claude']
  },
  {
    path: ['account', 'select'],
    summary: 'Select the account new agent launches use on this Mio host',
    usage:
      'mio account select --agent claude|codex|opencode|devin|gemini|copilot|grok|antigravity --account <id|email|label|system> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'agent', 'account'],
    notes: [
      "--account takes an id, email or label from `mio account list`, or `system` for the provider's own sign-in. An email shared by several accounts is refused; pass the id.",
      'The selection applies to agents launched on this host after it, like the status-bar account switcher. Antigravity has no `system` default.'
    ],
    examples: [
      'mio account select --agent claude --account me@work.example',
      'mio account select --agent codex --account system',
      'mio account select --agent antigravity --account me@gmail.example'
    ]
  },
  {
    path: ['account', 'rm'],
    aliases: [['account', 'remove']],
    destructive: true,
    summary: 'Remove a managed agent account and its private data',
    usage:
      'mio account rm --agent claude|codex|opencode|devin|gemini|copilot|grok|antigravity --account <id|email|label> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'agent', 'account'],
    notes: [
      'Deletes the credentials Mio saved for that account and the conversation data in its managed CLI profile. Stop its running agents first. System credentials are never removed.',
      'The Antigravity account agy is signed in to cannot be removed. Removing the selected account clears the selection, so agy launches with its own login.'
    ]
  }
]
