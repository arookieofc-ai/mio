import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const TRACE_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('trace show <issue|pr|sha> [--repo <owner/repo>] [--workdir <path>]', {
    summary:
      'Show the full Issue/PR-rooted observability trace (sessions, decisions, tests, reviews)',
    positionalArgs: ['query'],
    notes: [
      'Accepts an issue key (gh:owner/repo#123, linear:ENG-42, #123), PR reference/URL (pr:332), or a commit SHA.',
      'Commit SHAs are resolved via the local PR index first, then a single-commit git lookup for the PR number (never scans full repository history).'
    ],
    examples: [
      'mio trace show gh:owner/repo#123 --json',
      'mio trace show pr:332',
      'mio trace show 57e8587f --json'
    ]
  }),
  commandSpec(
    'trace logs <issue|pr|sha> [--kind <kind>] [--limit <n>] [--before <id>] [--repo <owner/repo>] [--workdir <path>]',
    {
      summary: 'List detailed vertical events recorded for an Issue or PR trace',
      positionalArgs: ['query'],
      notes: [
        'Valid --kind values: session.linked, command.run, test.run, decision.recorded, review.completed, hold.opened, hold.resolved, pr.linked.',
        'Each event includes sessionId pointers so you can jump directly to full transcripts via `mio search`.'
      ],
      examples: [
        'mio trace logs gh:owner/repo#123 --kind test.run --json',
        'mio trace logs pr:332 --kind decision.recorded'
      ]
    }
  ),
  commandSpec('trace list [--limit <n>]', {
    summary: 'List recently active Issue/PR observability traces on this Mio host',
    examples: ['mio trace list --limit 20 --json']
  })
]
