import { resolveInvokedCliCommand } from '../orchestration/recovery/runtime-compatibility'
import type { CommandSpec } from './command-spec'
import {
  findCommandSpec,
  isCommandGroup,
  matches,
  supportsBrowserPageFlag
} from '../arguments/args'
import { unknownCommandData } from './command-suggestion'
import { formatCommandScopedFlagHelp } from './command-scoped-flag-help'
import { FLAG_HELP_TEXT } from './flag-help-text'
import { ROOT_HELP_TEXT_PRIMARY } from './root-help-text-primary'
import { ROOT_HELP_TEXT_SECONDARY } from './root-help-text-secondary'

const ROOT_HELP_TEXT = [ROOT_HELP_TEXT_PRIMARY, ROOT_HELP_TEXT_SECONDARY].join('\n')
// Command lines only: leaves `name:mio`, paths, `mio://` and quoted `mio` names intact.
const CLI_COMMAND_WORD = /(^|[\s`(])mio(?=\s|$)/gm

export function printHelp(specs: CommandSpec[], commandPath: string[] = []): void {
  console.log(formatHelp(specs, commandPath))
}

function formatHelp(specs: CommandSpec[], commandPath: string[]): string {
  const exactSpec = findCommandSpec(specs, commandPath)
  if (exactSpec) {
    return withInvokedCliCommand(formatCommandHelp(exactSpec))
  }

  if (isCommandGroup(specs, commandPath)) {
    return withInvokedCliCommand(formatGroupHelp(specs, commandPath))
  }

  if (commandPath.length > 0) {
    const { nextSteps } = unknownCommandData(specs, commandPath)
    const recovery = nextSteps.map((step) => `Next step: ${step}`).join('\n')
    return `Unknown command: ${commandPath.join(' ')}${recovery ? `\n${recovery}` : ''}\n\n${withInvokedCliCommand(ROOT_HELP_TEXT)}`
  }

  return withInvokedCliCommand(ROOT_HELP_TEXT)
}

function withInvokedCliCommand(text: string): string {
  const command = resolveInvokedCliCommand()
  return command === 'mio'
    ? text
    : text.replace(CLI_COMMAND_WORD, (_match, prefix: string) => `${prefix}${command}`)
}

export function formatCommandHelp(spec: CommandSpec): string {
  const lines = [`mio ${spec.path.join(' ')}`, '', `Usage: ${spec.usage}`, '', spec.summary]
  const displayedFlags =
    spec.argumentMode === 'passthrough'
      ? []
      : supportsBrowserPageFlag(spec)
        ? [...spec.allowedFlags, 'page']
        : spec.allowedFlags

  if (displayedFlags.length > 0) {
    lines.push('', 'Options:')
    for (const flag of displayedFlags) {
      lines.push(`  ${formatCommandFlagHelp(flag, spec.path)}`)
    }
  }

  if (spec.notes && spec.notes.length > 0) {
    lines.push('', 'Notes:')
    for (const note of spec.notes) {
      lines.push(`  ${note}`)
    }
  }

  if (spec.examples && spec.examples.length > 0) {
    lines.push('', 'Examples:')
    for (const example of spec.examples) {
      lines.push(`  $ ${example}`)
    }
  }

  return lines.join('\n')
}

export function formatGroupHelp(specs: CommandSpec[], groupPath: string[]): string {
  const group = groupPath.join(' ')
  const lines = [`mio ${group}`, '', `Usage: mio ${group} <command> [options]`, '', 'Commands:']
  const members = specs.filter(
    (spec) =>
      spec.path.length > groupPath.length &&
      matches(spec.path.slice(0, groupPath.length), groupPath)
  )
  const visible = members.filter((spec) => spec.hidden !== true)
  // A group of only hidden commands was typed by name, so it lists them.
  for (const spec of visible.length > 0 ? visible : members) {
    lines.push(`  ${spec.path.slice(groupPath.length).join(' ').padEnd(18)} ${spec.summary}`)
  }
  lines.push('', `Run \`mio ${group} <command> --help\` for command-specific usage.`)
  return lines.join('\n')
}

const LINEAR_ALL_WORKSPACES_HELP = '--workspace <id|all>  Connected Linear workspace id, or all'
const LINEAR_COMMENT_ID_HELP = '--id <commentId>      Linear comment id (a UUID)'

// Exact command path:flag overrides precede family *:flag defaults.
const FLAG_HELP_OVERRIDES: Readonly<Record<string, string>> = {
  'terminal close:tab':
    '--tab                  Close the whole tab and wait for durable persistence',
  'terminal set-pane-title:title':
    '--title <text>         Custom title for one pane (pass "" to reset)',
  'linear issue:id': '--id <id>             Linear issue key, id, or URL',
  'linear comment edit:id': LINEAR_COMMENT_ID_HELP,
  'linear comment delete:id': LINEAR_COMMENT_ID_HELP,
  'linear search:query': '--query <text>        Text to search across Linear issues',
  'linear search:workspace': LINEAR_ALL_WORKSPACES_HELP,
  'linear list-issues:cursor':
    '--cursor <cursor>      Opaque cursor from a previous list-issues page; issued cursors bind the workspace, raw Linear cursors need --workspace',
  'linear list-issues:priority': '--priority <0-4>       0=none, 1=urgent, 2=high, 3=medium, 4=low',
  'linear list-issues:limit':
    '--limit <n>            Max issues to return; omit to return every match',
  'linear list-issues:workspace': LINEAR_ALL_WORKSPACES_HELP,
  'artifacts list:cursor':
    '--cursor <cursor>      Opaque cursor returned by a previous artifacts page',
  'orchestration worker-read:cursor':
    '--cursor <cursor>      Opaque cursor returned by a previous worker-read page',
  'orchestration worker-list:cursor':
    '--cursor <cursor>      Opaque page cursor copied from nextCursor',
  'orchestration worker-list:terminal-state':
    '--terminal-state <state> Terminal accounting filter: active, reclaimable, retained, release_pending, release_unknown, or released',
  'orchestration worker-list:include-remote':
    '--include-remote      Include connected-server worker observations',
  'linear comment add:reply-to': '--reply-to <id>       Comment id to reply to',
  'linear attach:url': '--url <url>           Absolute http(s) link to attach',
  'linear attach:title': '--title <text>        Attachment title',
  'linear create:title': '--title <text>        New Linear issue title',
  'linear create:team': '--team <key>          Linear team key',
  'linear create:parent': '--parent <id>         Parent Linear issue key, id, or URL',
  'linear create:parent-current': '--parent-current      Use the current linked issue as parent',
  'worktree create:parent-worktree':
    '--parent-worktree <selector> Parent selector such as identity:<identity>, active/current, id:<repo-id>::<path>, branch:<branch>, issue:<number>, path:<path>, folder:<id>, or worktree:<worktreeId>',
  'orchestration task-create:task-title':
    '--task-title <text>  Concise title for the orchestration task',
  'orchestration task-create:display-name':
    '--display-name <text> UI label shown for dispatched worker rows',
  'account add:agent': '--agent <id>           Provider to sign in to (default claude)',
  'account add:label': '--label <name>         Name for a new OpenCode, Devin or Gemini profile',
  'account add:reauthorize':
    '--reauthorize <id>     Renew a Copilot or Grok login, or finish an imported Gemini or OpenCode login',
  'account add:integration': '--integration <id>     Skip the OpenCode integration picker',
  'account add:method': '--method <id>          OpenCode login method',
  'account add:answer': '--answer <key=value>   OpenCode login form answer (repeatable)',
  'agent models:agent':
    '--agent <id>           Agent ID from mio agent installed (omit to list all installed agents)',
  'chat rename:session':
    '--session <id>        Chat session id (defaults to the chat this runs in)',
  'chat rename:name': '--name <text>         New name for the chat',
  'computer hotkey:key':
    '--key <key-combo>      Modifier chord with one key, e.g. CmdOrCtrl+A; a punctuation key is its unshifted character (CmdOrCtrl+, or CmdOrCtrl+Shift+/)',
  'computer press-key:key':
    '--key <key>            Single key: Return, Escape, Tab, Space, Backspace, Delete, Insert, Home, End, PageUp, PageDown, Left, Right, Up, Down, or one letter, digit or unshifted punctuation character',
  'orchestration *:full':
    '--full                 Print the full record Mio returned instead of the concise view',
  'linear *:workspace': '--workspace <id>      Connected Linear workspace id',
  'linear *:body': '--body <text>         Linear comment or issue body',
  'linear *:body-file': '--body-file <path|->  Read Linear body from a file or stdin',
  'linear *:write-id': '--write-id <uuid>     Retry id from linear_write_unconfirmed',
  'linear *:to': '--to <state>          Exact Linear workflow state name',
  'account *:agent': '--agent <id>           Account provider to manage',
  'account *:account': '--account <selector>   Saved id, email or label from mio account list'
}

function flagHelpOverride(command: string, flag: string): string | undefined {
  const key = `${command}:${flag}`
  return Object.hasOwn(FLAG_HELP_OVERRIDES, key) ? FLAG_HELP_OVERRIDES[key] : undefined
}

function formatCommandFlagHelp(flag: string, commandPath: string[]): string {
  const command = commandPath.join(' ')
  const scopedHelp = formatCommandScopedFlagHelp(command, flag)
  if (scopedHelp || typeof flag !== 'string') {
    return scopedHelp || formatFlagHelp(flag)
  }
  const separator = command.indexOf(' ')
  return (
    flagHelpOverride(command, flag) ??
    (separator === -1 ? undefined : flagHelpOverride(`${command.slice(0, separator)} *`, flag)) ??
    formatFlagHelp(flag)
  )
}

export function formatFlagHelp(flag: string): string {
  return FLAG_HELP_TEXT[flag] ?? `--${flag}`
}
