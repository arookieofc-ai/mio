import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec, commandWithFlags } from './command-options'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

const SITE_FLAGS = [...GLOBAL_FLAGS, 'site']

const jiraCommand = commandWithFlags(SITE_FLAGS)

export const JIRA_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('jira connection', {
    summary: 'List saved Jira site connections',
    notes: ['Reports saved connections, not verified Jira access or agent MCP authentication.']
  }),
  jiraCommand('jira issue <key> [--site <id>]', {
    summary: 'Read a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira issue ENG-123', 'mio jira issue ENG-123 --json']
  }),
  jiraCommand('jira list [--filter assigned|reported|all|done] [--limit <n>] [--site <id>]', {
    summary: 'List Jira issues for task triage',
    examples: ['mio jira list --filter assigned --limit 10 --json']
  }),
  {
    path: ['jira', 'search'],
    summary: 'Search Jira issues with JQL',
    usage: 'mio jira search <jql> [--limit <n>] [--site <id>] [--json]',
    allowedFlags: [...SITE_FLAGS, 'limit', 'jql'],
    positionalArgs: ['jql'],
    examples: [
      'mio jira search "project = ENG AND status = \'In Progress\'"',
      'mio jira search "assignee = currentUser() AND updated >= -1d" --json'
    ]
  },
  jiraCommand(
    'jira create --project <idOrKey> --type <issueTypeId> --title <text> [--body <text> | --body-file <path|->] [--fields-json <json>] [--user-field <key>...] [--site <id>]',
    {
      summary: 'Create a Jira issue',
      repeatableFlags: ['user-field'],
      examples: ['mio jira create --project ENG --type 10001 --title "Fix login redirect" --json']
    }
  ),
  {
    path: ['jira', 'project', 'list'],
    summary: 'List Jira projects',
    usage: 'mio jira project list [--site <id>] [--json]',
    allowedFlags: SITE_FLAGS,
    examples: ['mio jira project list --json']
  },
  jiraCommand('jira project types --project <idOrKey> [--site <id>]', {
    summary: 'List Jira issue types for a project',
    examples: ['mio jira project types --project ENG --json']
  }),
  jiraCommand('jira project fields --project <idOrKey> --type <id> [--site <id>]', {
    summary: 'List create fields for a Jira project and issue type',
    examples: ['mio jira project fields --project ENG --type 10001 --json']
  }),
  jiraCommand('jira comment list <key> [--site <id>]', {
    summary: 'List comments on a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira comment list ENG-123 --json']
  }),
  jiraCommand('jira comment add <key> (--body <text> | --body-file <path|->) [--site <id>]', {
    summary: 'Comment on a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira comment add ENG-123 --body "Fix is on staging"']
  }),
  jiraCommand('jira status list <key> [--site <id>]', {
    summary: 'List available transitions for a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira status list ENG-123 --json']
  }),
  jiraCommand('jira status set <key> (--to <name> | --to-id <transitionId>) [--site <id>]', {
    summary: 'Transition a Jira issue',
    positionalArgs: ['key'],
    examples: [
      'mio jira status set ENG-123 --to "In Review"',
      'mio jira status set ENG-123 --to-id 31 --json'
    ]
  }),
  jiraCommand('jira assignee list <key> [--query <text>] [--site <id>]', {
    summary: 'List assignable users for a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira assignee list ENG-123 --query alex --json']
  }),
  jiraCommand('jira assignee set <key> --to-id <accountId> [--site <id>]', {
    summary: 'Assign a Jira issue',
    positionalArgs: ['key'],
    examples: ['mio jira assignee set ENG-123 --to-id 5b10a2844c20165700ede21g --json']
  }),
  jiraCommand('jira assignee clear <key> [--site <id>]', {
    summary: 'Clear a Jira issue assignee',
    positionalArgs: ['key'],
    examples: ['mio jira assignee clear ENG-123 --json']
  }),
  {
    path: ['jira', 'priority', 'list'],
    summary: 'List Jira priorities',
    usage: 'mio jira priority list [--site <id>] [--json]',
    allowedFlags: SITE_FLAGS,
    examples: ['mio jira priority list --json']
  },
  jiraCommand('jira priority set <key> --to-id <priorityId> [--site <id>]', {
    summary: 'Set a Jira issue priority',
    positionalArgs: ['key'],
    examples: ['mio jira priority set ENG-123 --to-id 2 --json']
  }),
  jiraCommand('jira priority clear <key> [--site <id>]', {
    summary: 'Clear a Jira issue priority',
    positionalArgs: ['key'],
    examples: ['mio jira priority clear ENG-123 --json']
  }),
  jiraCommand('jira label set <key> --label <name> [--label <name>...] [--site <id>]', {
    summary: 'Replace the labels on a Jira issue',
    positionalArgs: ['key'],
    repeatableFlags: ['label'],
    examples: ['mio jira label set ENG-123 --label backend --label p1 --json']
  }),
  ...(['add', 'rm'] as const).map((verb) => ({
    path: ['jira', 'label', verb],
    summary: verb === 'add' ? 'Add labels to a Jira issue' : 'Remove labels from a Jira issue',
    usage: `mio jira label ${verb} <key> --label <name>... [--site <id>] [--json]`,
    allowedFlags: [...SITE_FLAGS, 'key', 'label'],
    positionalArgs: ['key'],
    repeatableFlags: ['label'],
    examples: [`mio jira label ${verb} ENG-123 --label backend --json`]
  }))
]
