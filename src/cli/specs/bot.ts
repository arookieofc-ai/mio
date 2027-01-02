import {
  CONNECTOR_REPLY_CHOICE_MAX_CHARS,
  CONNECTOR_REPLY_MAX_CHOICES,
  CONNECTOR_REPLY_MAX_FILES
} from '../../shared/connector-action-contract'
import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { SLACK_MARKDOWN, SLACK_MENTION, TEXT_FILE } from './slack'
import { BOT_CHATS_CLOSE_COMMAND_SPEC } from './bot-chats-close'

const BOT_NOTES = ['A bot lives on the computer that runs the command, in ~/.mio/bots/<name>.']

export const BOT_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['bot', 'create'],
    summary:
      'Propose a new bot to your owner as a card in your chat; it is created only when they accept',
    usage:
      'mio bot create --offer --name <name> --purpose <one sentence> [--template <id>] [--watches <text>] [--does <text>] [--reports <text>] [--worktree <selector>]... [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'name',
      'offer',
      'purpose',
      'template',
      'watches',
      'does',
      'reports',
      'worktree'
    ],
    repeatableFlags: ['worktree'],
    booleanFlags: ['offer'],
    notes: [
      ...BOT_NOTES,
      "Run it from a bot's chat when your owner asks for a new bot, or work fits no bot `mio bot list` shows. Nothing is created until they press Create bot (or Edit it first); a Not now comes back as a message.",
      '--purpose becomes the first line of its SOUL.md, written before its first turn; it starts by reading and reporting only. --template takes a built-in template id (pr-review, release, support…; a wrong id lists them all) and fills --name, --purpose, --watches, --does and --reports when you leave them out.',
      "--worktree takes id:<id> or name:<workspace name>, as `mio worktree ps` shows them; the new bot's first turn takes each over. Repeat it for several."
    ]
  },
  commandSpec('bot list', {
    summary: 'List the bots you can reach, what each is for, and the address that reaches it',
    notes: [
      ...BOT_NOTES,
      "What each is for is the first paragraph of its SOUL.md. `mio orchestration send --to bot:<name>` mails that bot's Chat.",
      "It also lists paired servers' bots (`--on <server>`) and, on a paired server, its connected paired computers with the bots each lets this Mio ask (`--on-client <computer>`)."
    ]
  }),
  commandSpec(
    'bot set --bot <name> [--agent <agent>] [--model <id|default>] [--effort <level|default>]',
    {
      summary:
        'Set an existing bot’s default agent, model, or reasoning effort for future chats and automations',
      notes: [
        'Pass --agent, --model, --effort, or a combination. A choice you leave out keeps its current value unless --agent switches to another agent (which clears the old agent’s model and options) or --model switches to a model that does not support the saved effort (which clears that effort).',
        'Pass --model default to reset the saved model and options back to defaults (applying any --effort passed in the same call), or --effort default to clear only the saved effort.',
        'The bot’s host validates the target agent, model, and effort before saving. Use `mio agent models --agent <agent>` to list valid model IDs.',
        'Changes the bot’s default agent, model, or reasoning effort for future chats and automations. On hosts that sync bot settings to open chats, chats using the bot’s defaults also switch on their next turn.'
      ]
    }
  ),
  BOT_CHATS_CLOSE_COMMAND_SPEC,
  commandSpec('bot chats [--bot <name>] [--all]', {
    summary:
      "List a bot's chats: each one's id, title, last activity, and what it was last asked and said",
    notes: [
      ...BOT_NOTES,
      "Run from a bot's chat it lists that bot's own chats, this one marked; --bot lists another bot's. Each row starts with the chat's id, the only thing --chat takes; the title only helps match your owner's words.",
      'Earlier Home Chats, closed when a new one started, take no mail and are hidden; --all shows them too.',
      '`mio orchestration send --to bot:<name> --chat <id> --type question|handoff` mails that chat instead of the Home Chat, and its answer comes back to you the same way. Your own other chats take mail too, --chat new starts a new one titled from --subject, and with no --chat it lands in the Home Chat; only the chat you send from is refused.'
    ]
  }),
  commandSpec('bot new-chat [--bot <name>]', {
    hidden: true,
    summary:
      'Start a new Home Chat: the bot forgets this conversation but keeps its soul and memory',
    notes: [
      'The old chat stays in history. Run from a bot’s Home Chat it starts that bot’s, once its owner asks.'
    ]
  }),
  commandSpec('bot memory forget --fact <text> [--bot <name>]', {
    hidden: true,
    summary: 'Take a fact out of MEMORY.md',
    notes: [
      'Pass the fact’s words, or its whole line. Every line stating it goes.',
      'Use it to remove or replace a line: one taken out of MEMORY.md any other way is put back when the turn ends.'
    ]
  }),
  commandSpec('bot suggest --title <text> --why <text> --ask <text> [--link <url>]', {
    hidden: true,
    summary: 'From a look-around run: add one next step to the owner’s Suggestions',
    notes: [
      'Run it from a look-around run; at most 5 a run. --ask is the exact message Start puts in the bot’s message box.'
    ]
  }),
  {
    path: ['bot', 'reply'],
    summary: 'Answer, as this bot, in the issue, pull request or thread that woke this run',
    usage:
      'mio bot reply [--text <text> | --text-file <path|->] [--note <path:line:text>]... [--file <path>]... [--choice <label>]... [--react <emoji>] [--json]\n       mio bot reply --leave-thread [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'text',
      'text-file',
      'note',
      'file',
      'choice',
      'react',
      'leave-thread'
    ],
    booleanFlags: ['leave-thread'],
    repeatableFlags: ['note', 'file', 'choice'],
    notes: [
      'For a progress note, a question or line notes before your final message, which Mio posts there for you. Anywhere else, use `gh`, `mio linear` or `mio slack`.',
      'On a pull request, each --note posts as an inline review note (up to 30) with --text as the review, and your final message is then not posted; elsewhere notes follow the text as path:line lines.',
      `--file attaches a file (up to ${CONNECTOR_REPLY_MAX_FILES} files, each up to what Slack takes) in the Slack thread that woke you. Repeat it to send several, and put their words in the same call's --text: they post together as one message. GitHub and Linear take no files: link to it instead.`,
      `--choice puts a button under your --text in the Slack thread that woke you (up to ${CONNECTOR_REPLY_MAX_CHOICES}, each up to ${CONNECTOR_REPLY_CHOICE_MAX_CHARS} characters). Repeat it for each option. When someone who can ask you presses one, it comes back to you as their next message in the thread, with the label as its text; the first press is the answer and the buttons close. GitHub and Linear take no buttons.`,
      'In a Slack thread, Mio manages the reactions on the message that woke you, so never add 👀 or ✅ yourself. Use `--react` only when a reaction such as 👍 is your whole response, and then make your final message only NO_REPLY.',
      '--leave-thread stops Mio waking you in the Slack thread that woke you, until someone @mentions you there. Only you and only that thread; Mio posts the confirmation. Use it alone, when the person asking wants you to leave.',
      TEXT_FILE,
      `In Slack: ${SLACK_MENTION} ${SLACK_MARKDOWN}`
    ]
  },
  commandSpec(
    'bot connectors [--offer <slack|linear|github|google|webhook> [--workspace <name>]]',
    {
      summary:
        'Show, per service, which tool to use, who it acts as, whether it is signed in, and where this bot is',
      notes: [
        "Run it from a bot's chat. GitHub and Linear act as the bot's owner (gh, mio linear); Slack is the bot itself (mio slack). A service that isn't signed in prints the one line to tell its owner.",
        "Lists each workspace the bot is in (and each Linear workspace's teams) as refs for automations.",
        '--offer shows the owner a Connect card in this chat; when the turn answers a Slack, Linear or GitHub thread, the answer says what to tell the owner there (on Slack, a line that gets an Open in Mio link). --workspace names a workspace or org they asked for that is not listed. Already connected: it says so and shows no card. Signed out of Mio: a connector the bot has, or webhook, shows a Sign in line instead.'
      ]
    }
  ),
  commandSpec('bot import sources', {
    summary: 'List the bots OpenClaw, Hermes and OpenBot keep on this computer, and their folders',
    notes: ['Reads folder names only; it opens no config, keys or databases.']
  }),
  {
    path: ['bot', 'import', 'read'],
    summary:
      "Read another app's file for an import, with anything that looks like a secret left out",
    usage: 'mio bot import read <file|folder|->',
    allowedFlags: [...GLOBAL_FLAGS, 'path'],
    positionalArgs: ['path'],
    notes: [
      'A folder lists its files and marks the ones never read. - reads what another command pipes in.',
      'Refuses key, login and chat-history files (.env, auth.json, credentials/, sessions/ and the like), and replaces each line that looks like it holds a secret.'
    ]
  },
  commandSpec('bot import plan --file <plan.json>', {
    summary:
      'Show your owner your plan for bringing a bot over from another app, as a card in your chat',
    notes: [
      'Run it from your chat. The file is JSON: {"app","name","again"?,"items":[{"group":"comes|changed|already|stays","what","to"?,"why"}]}.',
      'Your owner ticks what to bring and answers in this chat; write nothing before that answer.'
    ]
  }),
  commandSpec('bot import done --file <done.json>', {
    summary: 'Show your owner what an import brought over, as a summary card in your chat',
    notes: [
      'Run it from your chat. The file is JSON: {"app","name","created":[{"kind":"soul|memory|abilities|automations|tools|other","what","detail"?}],"stayed":[...],"paused":<schedules created paused>}.'
    ]
  }),
  commandSpec('bot tools [--bot <name>]', {
    summary:
      "List a bot's own tools (MCP servers) and the ones it gets from your Claude Code or Codex",
    notes: [
      'Run from a bot’s chat it lists that bot’s tools; a tool that needs a sign-in or won’t start says so.'
    ]
  }),
  commandSpec('bot tools add <url|command> [--name <name>] [--bot <name>]', {
    summary: 'Give a bot a tool of its own: an MCP server by its URL or the command that starts it',
    positionalArgs: ['source'],
    notes: [
      'Quote a command: mio bot tools add "npx -y @notionhq/notion-mcp-server". Only this bot gets it; it keeps every tool from your own setup too.',
      'A server that signs in in a browser needs `mio bot tools connect <name>` once.'
    ]
  }),
  commandSpec('bot tools rm <name> [--bot <name>]', {
    summary: "Remove one of a bot's own tools",
    positionalArgs: ['name']
  }),
  {
    path: ['bot', 'tools', 'connect'],
    summary: "Sign one of a bot's own tools in, in the browser",
    usage: 'mio bot tools connect <name> [--finish <address>] [--bot <name>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'name', 'bot', 'finish'],
    positionalArgs: ['name'],
    notes: [
      'Prints the page to open; the sign-in finishes when it is done in the browser.',
      "Signed in on another computer? Its browser ends on a page that can't load: pass that address with --finish.",
      'For a paired server’s bot (--environment), an app Mio signs in to prints its page and waits: paste the address you landed on.'
    ]
  },
  commandSpec('bot work list [--bot <name>]', {
    hidden: true,
    summary: 'List the work a bot started: each worker, its state, PR link, age and source',
    notes: ['Run from a bot’s chat it lists that bot’s work.']
  }),
  commandSpec('bot work forget', {
    hidden: true,
    summary: "Forget this conversation's work, so its next request starts a new worker",
    notes: [
      'Run it from the conversation, only when its owner says to forget the work or start fresh.'
    ]
  }),
  commandSpec(
    'bot look-around set [--bot <name>] [--on|--off] [--every every-4h|every-2h|twice-daily|mornings] [--weekdays-only|--every-day] [--focus <text>]',
    {
      hidden: true,
      summary: 'Change what a bot looks for, how often, or turn Look around on or off',
      booleanFlags: ['on', 'off', 'weekdays-only', 'every-day'],
      // Global --focus is a boolean; here it takes text, so `--focus "a b"` and `--focus ""` work.
      valueFlags: ['focus'],
      notes: [
        'Run from a bot’s chat it changes that bot; the chat shows what changed.',
        '--focus "" clears it, so the bot looks for anything waiting on its owner.'
      ]
    }
  )
]
