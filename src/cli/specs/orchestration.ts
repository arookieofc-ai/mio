import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { ORCHESTRATION_SEND_FLAGS } from './orchestration-send-flags'
import type { CommandSpec } from '../discovery/command-spec'
import { ORCHESTRATION_GATE_COMMAND_SPECS } from './orchestration-gate-specs'
import { ORCHESTRATION_RUN_COMMAND_SPECS } from './orchestration-run-specs'
import { ORCHESTRATION_WORKER_COMMAND_SPECS } from './orchestration-worker-specs'

const REPLY_FLAGS = ['id', 'body', 'body-file', 'run', 'from', 'on', 'retry-request']

export const ORCHESTRATION_COMMAND_SPECS: CommandSpec[] = [
  ...ORCHESTRATION_RUN_COMMAND_SPECS,
  {
    path: ['orchestration', 'send'],
    summary: 'Send an inter-agent message',
    usage:
      'mio orchestration send --subject <text> [--to <run:id|dispatch:id|bot:name|legacy_handle>] [--chat <id|new> | --item <n> [--file <path>]...] [--on <server> | --on-client <computer>] [--run <run_id>] [--from <handle>] [--body <text> | --body-file <path|->] [--type <type>] [--priority <level>] [--thread-id <id>] [--payload <json>] [--task-id <id>] [--dispatch-id <id>] [--outcome <succeeded|failed>] [--files-modified <csv>] [--report-path <path>] [--phase <text>] [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, ...ORCHESTRATION_SEND_FLAGS],
    identityFlagRoles: { from: 'caller' },
    repeatableFlags: ['file'],
    notes: [
      'send = always wakes the recipient; task-update --note = passive, never wakes.',
      'Valid --type values: status, dispatch, worker_done, merge_ready, escalation, handoff, decision_gate, question.',
      'To answer a worker question, use orchestration reply --id <msg_id> --body <text> with the same Mio CLI executable.',
      'Group addresses (@all, @idle, @codex, ...) reach the live Dispatches of your own Run; a sender in no Run must use run:<id> or dispatch:<id>. @worktree:<id> names one workspace.',
      'Run groups exclude their owning coordinator; send to run:<id> to raise something with yours. Nested coordinators receive group mail in their child Run mailbox; @worktree:<id> includes workspace coordinators. On Windows PowerShell, quote group addresses such as --to "@all" or --to "@worktree:<id>".',
      '--to bot:<name> (or bot:<id>) mails another bot on this computer with --type handoff (it takes over), --type question (it answers you by mail) or --type status (information, with no job and nothing back); `mio bot list` prints each command. It carries whom your turn is for, and the bot takes it whoever that is: every bot runs as your owner.',
      'With --to bot:<name>, --chat <id> (from `mio bot chats`) lands it in that chat of the bot instead of its Home Chat, and --chat new starts a new chat on the bot for a handoff or question, titled from --subject. Without --chat it lands in the Home Chat, whoever your turn is for. All three work for your own bot too; only the chat you send from is refused, and nothing is sent.',
      "Mail about one of a bot's items goes to the chat that owns it: --item <n> with --to bot:<name> (yours too) lands it there, or in the Home Chat once that chat is gone. --file <path> (repeat it) sends files with it, copied to that bot's computer. With --to dispatch:<id> of a worker that has finished, --item <n> starts its follow-up for that item, as worker-start --item does, so its report names the item.",
      "worker_done is an exact-Dispatch signal and cannot target groups; omit --to to use the Dispatch's Run mailbox. worker_done requires --outcome succeeded or --outcome failed. failed means only that the worker could not finish (e.g. no access to the repo); finished work is succeeded even when results are bad (e.g. tests found bugs), with the problems listed in the body.",
      'From a worker, an omitted recipient defaults to its coordinator, also after it finished; mail sent after finishing, worker_done included, leaves the finished task unchanged.',
      'Use --to dispatch:<id> for attempt-specific coordinator guidance; Mio durably relays it to a connected worker server.',
      'A worker_done with the active task/dispatch IDs completes that task only from the dispatched pane. When stable pane identity is unavailable, the sender handle must exactly match the dispatch assignee; injected preambles include the correct --from value.',
      'Prefer --task-id/--dispatch-id/etc. over raw --payload JSON in worker commands; PowerShell strips JSON quotes easily.',
      'For a long or multi-line body, write it to a file and pass --body-file <path> (or - for stdin); the CLI reads it on this computer, so no shell quoting applies.',
      '--on <server> mails a terminal or chat agent on a paired server (--to term_… or mio_session_id:…). Your own Mio carries it, and replies come back to your own check. From an agent, --environment runs the command on that server and delivers no mail.',
      "--on-client <computer> mails a bot on a computer paired to this Mio (--to bot:<id>), as `mio bot list` or its mention in your chat names it; its reply comes back to your own check. A bot that computer does not always let this Mio ask needs its owner's OK or declines. The send fails at once if Mio cannot identify that computer."
    ]
  },
  {
    path: ['orchestration', 'check'],
    summary: "Check this agent's messages",
    usage:
      'mio orchestration check [--terminal <handle>] [--run <run_id>] [--ack <delivery_id>] [--unread | --peek | --all] [--types <type,...>] [--format] [--wait] [--timeout-ms <n>] [--retry-request <id>] [--json]\n' +
      "  default: return the bound Run's oldest unread FIFO batch and mark it handled.\n" +
      '  --ack: optional; acknowledges a batch from an older Mio that does not mark it.\n' +
      '  --peek: return only unread messages without marking them read.\n' +
      '  --all: return recent messages for the handle; does not mark read.\n' +
      '  --wait: block until a matching message arrives or --timeout-ms expires.\n' +
      '          Emits JSON keepalive lines to stderr every 15s so the caller can\n' +
      '          tell the process is alive. `_keepalive` is unrelated to heartbeat\n' +
      '          messages; `_heartbeat` remains as a deprecated compatibility alias.\n' +
      '          Filter with `jq "select(._keepalive|not)"` when merging streams.',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'terminal',
      'run',
      'ack',
      'unread',
      'peek',
      'all',
      'types',
      'format',
      'wait',
      'timeout-ms',
      'retry-request'
    ],
    booleanFlags: ['peek', 'format'],
    identityFlagRoles: { terminal: 'caller' },
    notes: [
      'On Windows PowerShell, quote comma-separated type filters, e.g. --types "worker_done,escalation".',
      '--types is the wake condition for --wait; a returned Delivery is always the whole FIFO batch, so it is never filtered by type. Without --wait it has no effect on consuming checks. Only --peek and --all filter their rows.',
      '--format renders the returned rows as local text only; it never writes to another terminal.',
      "A consuming check marks the batch it returns as handled, so the next check returns newer mail; no --ack is needed. Several --wait calls may wait on one inbox; waiting reserves nothing, listeners woken by the same arrival get the same Delivery, and --ack of a handled Delivery is a no-op. Consuming checks belong to the agent itself. A script that only watches the inbox must use --peek (including --peek --wait) and must never --ack, or it takes mail the agent never sees. If a check response was lost, rerun it with the --retry-request it printed to get the same batch. To find mail after losing context, run mio orchestration inbox --terminal <mailbox> --limit <n> --full and name the mailbox: run:<run_id> for a coordinator's bound Run, or dispatch:<dispatch_id> for a worker, including mail it read before it bound a helper Run."
    ]
  },
  {
    path: ['orchestration', 'reply'],
    summary: 'Reply to a message',
    usage:
      'mio orchestration reply --id <msg_id> (--body <text> | --body-file <path|->) [--run <run_id>] [--from <handle>] [--retry-request <id>] [--json]',
    // --on is accepted only to refuse it with the fix; a reply finds its server by itself.
    allowedFlags: [...GLOBAL_FLAGS, ...REPLY_FLAGS],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'A reply to mail from an agent on another server goes back to that server by itself; no flag is needed.'
    ]
  },
  {
    path: ['orchestration', 'inbox'],
    summary: 'Show messages across (or for) recipients',
    usage:
      'mio orchestration inbox [--limit <n>] [--terminal <handle>] [--run <run_id>] [--full] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'limit', 'terminal', 'run', 'full'],
    identityFlagRoles: { terminal: 'target' },
    notes: [
      'Rows preview each body in 200 characters and keep only payload ids; --full prints them whole.',
      'Without --terminal or --run it lists every mailbox on this Mio. --run <run_id> keeps all mail in that Run, including mail to its workers; --terminal run:<run_id> keeps only the coordinator mailbox.'
    ]
  },
  {
    path: ['orchestration', 'task-create'],
    summary: 'Create an orchestration task',
    usage:
      'mio orchestration task-create (--spec <text> | --spec-file <path|->) [--task-title <text>] [--display-name <text>] [--deps <json_array>] [--parent <task_id>] [--run <run_id>] [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'spec',
      'spec-file',
      'task-title',
      'display-name',
      'deps',
      'parent',
      'run',
      'from',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' }
  },
  {
    path: ['orchestration', 'task-list'],
    summary: 'List orchestration tasks',
    booleanFlags: ['brief', 'graph'],
    usage:
      'mio orchestration task-list [--status <status>] [--ready] [--brief] [--graph] [--run <run_id>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'status', 'ready', 'brief', 'graph', 'run', 'from'],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'Rows show id, status, and title; --full adds each spec and result, where --brief collapses whitespace and caps each spec at 160 characters.'
    ]
  },
  {
    path: ['orchestration', 'task-route'],
    summary: 'Route a completed workflow visit',
    booleanFlags: ['finish', 'verify-github'],
    usage:
      'mio orchestration task-route --id <task_id> (--next <node[,node...]> [--acceptance-file <path|->] | --finish | --hold <reason> | --verify-github [--pr <number>]) [--reason <text>] [--run <run_id>] [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'id',
      'next',
      'finish',
      'hold',
      'verify-github',
      'reason',
      'acceptance-file',
      'pr',
      'run',
      'from',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' }
  },
  {
    path: ['orchestration', 'pipeline-override'],
    summary: 'Override a pipeline node agent, model, or effort mid-run',
    booleanFlags: ['clear'],
    usage:
      'mio orchestration pipeline-override --node <node_id> (--agent <agent|default> | --model <id|none> | --effort <level|none> | --clear) [--run <run_id>] [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'node',
      'agent',
      'model',
      'effort',
      'clear',
      'run',
      'from',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'Updates the dynamic runtime override for a worker node in the active pipeline run without mutating the saved automation definition.',
      'Applies to ready/pending visits immediately and propagates to upcoming, looped, and retried visits. Use --clear to revert the node to its pipeline schema or automation default.'
    ]
  },
  {
    path: ['orchestration', 'task-update'],
    summary: 'Update a task status or passive worker note',
    usage:
      'mio orchestration task-update [--id <task_id>] (--status <status> [--result <text>] | --note <text> | --note-file <path|->) [--run <run_id>] [--from <handle>] [--dispatch-capability <token>] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'id',
      'status',
      'result',
      'note',
      'note-file',
      'run',
      'from',
      'dispatch-capability',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'send = always wakes the recipient; task-update --note = passive, never wakes.',
      '--note (<= 500 chars, active workers only, omit --id) records passive progress on your active Dispatch without changing status; coordinators update --status with --id.',
      'Valid --status values: pending, ready, dispatched, completed, failed, blocked.',
      'To cancel a Task, stop or abandon its worker, then set --status failed --result cancelled; a later worker-start --retry-of reopens it.'
    ]
  },
  ...ORCHESTRATION_WORKER_COMMAND_SPECS,
  {
    path: ['orchestration', 'dispatch'],
    summary: 'Dispatch a task to a terminal',
    usage:
      'mio orchestration dispatch --task <task_id> --to <handle> [--from <handle>] [--run <run_id>] [--inject] [--dry-run] [--return-preamble] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'task',
      'to',
      'from',
      'run',
      'inject',
      'dry-run',
      'return-preamble',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' }
  },
  {
    path: ['orchestration', 'request-show'],
    summary: 'Ask whether one orchestration mutation request already took effect',
    usage: 'mio orchestration request-show --request <request_id> [--on <server>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'request', 'on'],
    notes: [
      'Read-only: it never starts, retries, or settles anything, so it is safe to run after any lost response.',
      'completed means the mutation landed and --retry-request replays the recorded outcome instead of starting a second one. pending means the original mutation is still running or Mio restarted before recording its outcome; wait for a live original command, otherwise replay with --retry-request.',
      'absent means this runtime holds no receipt for that request under your caller identity: it never arrived, it failed before recording anything, or the receipt was pruned. Absent is not proof that nothing happened.',
      'A command about a worker on a paired server keeps its receipt on that server; --on <server> asks there.'
    ]
  },
  {
    path: ['orchestration', 'dispatch-show'],
    summary: 'Show dispatch context for a task',
    usage:
      'mio orchestration dispatch-show --task <task_id> [--preamble] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'preamble', 'from'],
    booleanFlags: ['preamble'],
    identityFlagRoles: { from: 'target' }
  },
  {
    path: ['orchestration', 'ask'],
    summary: 'Ask the coordinator a question; Mio wakes you with the answer',
    usage:
      'mio orchestration ask (--question <text> | --resume <message_id>) [--to <run:id>] [--run <run_id>] [--options <csv>] [--wait] [--timeout-ms <n>] [--from <handle>] [--retry-request <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'to',
      'run',
      'question',
      'resume',
      'dispatch-capability',
      'options',
      'wait',
      'timeout-ms',
      'from',
      'retry-request'
    ],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'From a worker, a new question goes to its coordinator and ask returns at once: end your turn, and Mio wakes you with the answer as mail. A worker that already finished waits for the answer instead. --wait and --resume block until the answer instead; --timeout-ms accepts 1 to 1800000 ms per wait (default 600000 = 10 minutes, max 30 minutes), and a timeout leaves the question pending.'
    ]
  },
  {
    path: ['orchestration', 'coordinator-start'],
    aliases: [['orchestration', 'run']],
    summary: 'Retired: load the current orchestration skill',
    usage:
      'mio orchestration coordinator-start --spec <text> [--from <handle>] [--poll-interval-ms <n>] [--max-concurrent <n>] [--worktree <selector>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'spec',
      'from',
      'poll-interval-ms',
      'max-concurrent',
      'worktree'
    ],
    identityFlagRoles: { from: 'caller' },
    notes: [
      'This command performs no effects and returns the exact `skills get orchestration --full` recovery action.',
      'Use the lightweight Run, Task, and worker-start primitives described by the current skill.'
    ]
  },
  {
    path: ['orchestration', 'coordinator-stop'],
    aliases: [['orchestration', 'run-stop']],
    summary: 'Retired: load the current orchestration skill',
    usage: 'mio orchestration coordinator-stop [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'This command performs no effects and returns the exact `skills get orchestration --full` recovery action.'
    ]
  },
  ...ORCHESTRATION_GATE_COMMAND_SPECS,
  {
    path: ['orchestration', 'reset'],
    destructive: true,
    summary: 'Reset one explicit orchestration state scope',
    usage: 'mio orchestration reset (--all | --tasks | --messages) [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'all', 'tasks', 'messages', 'retry-request']
  }
]
