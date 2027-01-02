import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'

export const PROJECT_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('project list', {
    summary: 'List durable projects known to Mio',
    examples: ['mio project list', 'mio project list --json']
  }),
  commandSpec('project setups [--project <id>] [--host <host>]', {
    summary: 'List project host setups',
    notes: [
      "Lists only the Mio that answers: a project set up only on a paired server is not listed until you ask that server. --environment <environment-id> returns everything that server lists, with its own machine's rows as hostId local; --host runtime:<environment-id> returns only those rows and leaves out the server's SSH targets. --environment local pins the read to this machine whatever MIO_ENVIRONMENT or a pairing code selects.",
      'A setup means a project is available on a host at a concrete filesystem path.',
      '--host runtime:<environment-id> runs the command on that paired Mio server instead of filtering this runtime; unknown environment ids are rejected rather than answered with an empty list.',
      'Run `mio environment list` to see the environment ids that runtime:<environment-id> accepts. It matches ids only, never environment names.',
      "A routed --host runtime:<id> also lists that server's own local-stamped setups, because both spellings name the machine the command reached."
    ],
    examples: [
      'mio project setups',
      'mio project setups --project github:arookieofc/mio',
      'mio project setups --host local',
      'mio project setups --host runtime:03ef704c-b180-4b10-998d-e28fbd5de9a3'
    ]
  }),
  commandSpec(
    'project setup-existing-folder --project <id> --host <host> --path <path> [--kind git|folder] [--display-name <name>]',
    {
      summary: 'Make a project available on a host by importing an existing folder',
      notes: [
        'For remote runtimes, --path must be an absolute path on the remote server.',
        '--host takes local, ssh:<target-id>, runtime:<environment-id>, or the bare host name `mio host list` prints for any of them.',
        'SSH targets are set up through the desktop UI because the desktop client owns SSH connections.',
        "--project takes a project id or an existing project's name. A remote-backed Git folder's project id usually comes from its remote: github:owner/repo, github:<host>/owner/repo for GitHub Enterprise, or git:<host>/<path> for other remotes."
      ],
      examples: [
        'mio project setup-existing-folder --project github:arookieofc/mio --host local --path ~/mio',
        'mio project setup-existing-folder --project github:arookieofc/mio --host runtime:03ef704c-b180-4b10-998d-e28fbd5de9a3 --path /home/me/mio --kind git --json'
      ]
    }
  ),
  commandSpec(
    'project setup-clone --project <id> --host <host> --url <clone-url> --destination <path> [--folder-name <name>] [--display-name <name>]',
    {
      summary: 'Make a project available on a host by cloning a repository',
      notes: [
        'For remote runtimes, --destination must be an absolute parent directory on the remote server.',
        '--folder-name sets the folder created inside --destination; it defaults to the repository name from the URL.',
        '--host takes local, ssh:<target-id>, runtime:<environment-id>, or the bare host name `mio host list` prints for any of them.',
        'SSH targets are cloned through the desktop UI because the desktop client owns SSH connections.'
      ],
      examples: [
        'mio project setup-clone --project github:arookieofc/mio --host local --url https://github.com/arookieofc/mio.git --destination ~/src',
        'mio project setup-clone --project github:arookieofc/mio --host runtime:03ef704c-b180-4b10-998d-e28fbd5de9a3 --url https://github.com/arookieofc/mio.git --destination /srv --json'
      ]
    }
  ),
  commandSpec(
    'project setup-create --project <id> --host <host> [--setup-id <id>] [--path <path>] [--kind git|folder] [--display-name <name>] [--worktree-base-path <path>] [--git-username <name>] [--state ready|not-set-up|setting-up|error|unsupported] [--method imported-existing-folder|cloned|provisioned]',
    {
      summary: 'Create independent project host setup metadata',
      notes: [
        'Creates setup metadata without registering a repo compatibility record.',
        '--host takes local, ssh:<target-id>, runtime:<environment-id>, or the bare host name `mio host list` prints for any of them.',
        'Use setup-existing-folder when Mio should import and manage an actual checkout path now.'
      ],
      examples: [
        'mio project setup-create --project github:arookieofc/mio --host runtime:03ef704c-b180-4b10-998d-e28fbd5de9a3 --state setting-up --method provisioned --json'
      ]
    }
  ),
  commandSpec(
    'project setup-update --setup <setup-id> [--host <host>] [--display-name <name>] [--path <path>] [--worktree-base-path <path>] [--git-username <name>] [--kind git|folder] [--state ready|not-set-up|setting-up|error|unsupported] [--method legacy-repo|imported-existing-folder|cloned|provisioned]',
    {
      summary: 'Update project host setup metadata',
      notes: [
        'Repo-backed setups mirror safe fields onto the repo record.',
        '--host picks the setup when the project is set up on more than one host under the same setup id.',
        'Path and availability state changes are only supported for independent setup records.'
      ],
      examples: [
        'mio project setup-update --setup github:arookieofc/mio::gpu --display-name "GPU VM"',
        'mio project setup-update --setup github:arookieofc/mio::gpu --path /srv/mio --state ready --json'
      ]
    }
  ),
  commandSpec('project setup-delete --setup <setup-id> [--host <host>] [--force]', {
    destructive: true,
    summary: 'Remove a project host setup',
    notes: [
      'Independent setups are removed directly.',
      'Repo-backed setups remove the registered repo compatibility record.',
      'Refuses while the project has open terminals or saved workspace details; --force removes it anyway.'
    ],
    examples: ['mio project setup-delete --setup github:arookieofc/mio::gpu --json']
  })
]
