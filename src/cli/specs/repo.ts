import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const REPO_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('repo list', { summary: 'List repos registered in Mio' }),
  commandSpec('repo add --path <path> [--kind git|folder]', {
    summary: 'Add a project to Mio by filesystem path',
    notes: [
      'Defaults to git. Use --kind folder for an ordinary directory, including a parent of separate Git repositories; worktrees attached to a folder workspace appear in its Source Control panel, one section each.',
      'With --environment, --path must be an absolute path on that Mio server.'
    ],
    examples: ['mio repo add --path /abs/path/to/folder --kind folder --json']
  }),
  commandSpec('repo show --repo <selector>', { summary: 'Show one registered repo' }),
  commandSpec(
    'repo set --repo <selector> [--external-worktree-visibility show|hide|inherit] [--browser-profile <id>|inherit]',
    {
      summary: "Set a repo's non-Mio worktree visibility or browser profile",
      notes: [
        'show and hide override the global non-Mio worktree visibility default for this repo; inherit clears the override.',
        'Per-worktree visibility rules still apply.',
        "--browser-profile picks the profile new browser tabs in this repo use, overriding the Browser setting's profile for new tabs; inherit clears it. Ids come from `mio tab profile list`; `default` is the Default profile."
      ],
      examples: [
        'mio repo set --repo path:/path/to/repo --external-worktree-visibility show --json',
        'mio repo set --repo name:acme-web --browser-profile <profileId> --json'
      ]
    }
  ),
  commandSpec('repo hide --repo <selector> [--host <host>]', {
    summary: "Hide a project from Mio's sidebar",
    notes: [
      'Only the view changes: open terminals, agents, automations and scripts keep running, and repo list still lists the repo with hiddenAt set.',
      "Hiding applies to one host's copy; with --host, it picks which copy of a repo set up on several hosts.",
      'On a paired Mio server the flag lives on that server, so it hides the project for everyone connected to it.'
    ],
    examples: ['mio repo hide --repo name:mio --json']
  }),
  commandSpec('repo unhide --repo <selector> [--host <host>]', {
    summary: "Show a hidden project in Mio's sidebar again",
    notes: ["Shows one host's copy again; on a paired Mio server, for everyone connected to it."]
  }),
  commandSpec('repo set-base-ref --repo <selector> --ref <ref>', {
    summary: "Set the repo's default base ref for future worktrees"
  }),
  commandSpec('repo search-refs --repo <selector> --query <text> [--limit <n>]', {
    summary: 'Search branch/tag refs within a repo'
  })
]
