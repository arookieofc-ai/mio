import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

const MANAGED_SERVER_NOTES = [
  '--environment names a managed Mio server this machine deployed over SSH (see `mio environment list`); it is a selector here, not a routing flag.',
  'Runs on this machine’s Mio desktop app, the same action as Settings > Mio on your SSH hosts. A runtime without the SSH registry (headless `mio serve`) refuses it.'
] as const

export const MANAGED_SERVER_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['environment', 'status'],
    summary: 'Show a managed Mio server’s active version, terminals and pending work',
    usage: 'mio environment status --environment <selector> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment'],
    notes: [...MANAGED_SERVER_NOTES],
    examples: ['mio environment status --environment build-box']
  },
  {
    path: ['environment', 'update'],
    summary: 'Update a managed Mio server to this build’s version',
    usage: 'mio environment update --environment <selector> [--force [--yes]] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment', 'force', 'yes'],
    notes: [
      'Without --force, an update that would restart over running terminals is deferred and reported, not applied.',
      'When the server cannot count its terminals, --force alone still defers. --force --yes goes ahead only if no terminal daemon is running, and terminals the server runs itself end, the same as Update anyway in Settings > Mio on your SSH hosts.',
      ...MANAGED_SERVER_NOTES
    ],
    examples: ['mio environment update --environment build-box']
  },
  {
    path: ['environment', 'rollback'],
    destructive: true,
    summary: 'Roll a managed Mio server back to its previous version',
    usage: 'mio environment rollback --environment <selector> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment'],
    notes: [...MANAGED_SERVER_NOTES]
  },
  {
    path: ['environment', 'recover'],
    summary: 'Finish or undo a managed Mio server’s interrupted update, rollback or stop',
    usage:
      'mio environment recover --environment <selector> [--accept-changed-state --yes] [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment', 'accept-changed-state', 'yes'],
    notes: [
      'When a rejected build changed profile state, recover refuses rather than restart the previous build over it. --accept-changed-state --yes restores the prelaunch snapshot instead, the same as Restore in Settings > Mio on your SSH hosts; what the rejected build changed is discarded.',
      ...MANAGED_SERVER_NOTES
    ],
    examples: [
      'mio environment recover --environment build-box',
      'mio environment recover --environment build-box --accept-changed-state --yes'
    ]
  },
  {
    path: ['environment', 'stop'],
    destructive: true,
    summary: 'Stop a managed Mio server and unlink it from this machine (decommission)',
    usage: 'mio environment stop --environment <selector> --yes [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment', 'yes'],
    notes: [
      'Stops miod on the SSH host and, once the host proves it exited, removes the server from this machine and disconnects the host. Its terminals end. Connecting the host again sets up a new server. Requires --yes.',
      'If the host cannot prove miod exited, the server stays linked and the refusal says why; nothing is removed on a guess. For a host that is gone for good, use `mio environment forget`.',
      'If this server is the default host for new projects, choose another one first. `mio environment cancel-stop` withdraws a stop miod has not acted on yet.',
      ...MANAGED_SERVER_NOTES
    ],
    examples: ['mio environment stop --environment build-box --yes']
  },
  {
    path: ['environment', 'forget'],
    destructive: true,
    summary: 'Unlink a managed Mio server (SSH or WSL host) without stopping it',
    usage: 'mio environment forget --environment <selector> --yes [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment', 'yes'],
    notes: [
      'Removes the server from this machine without contacting its host, so the SSH host can then be removed. Use it when the host was deleted or can never be reached again. Requires --yes.',
      'For a WSL host, removes the host from this machine without contacting its distro, for example when Mio can no longer reach its server there.',
      'Nothing on the host is stopped: if it comes back, miod may still be running there.',
      'The SSH host is left disconnected, since no Mio server serves it any more. Connecting it again (Connect in Mio) sets its server up again, relinking one still running there.',
      ...MANAGED_SERVER_NOTES
    ],
    examples: ['mio environment forget --environment build-box --yes']
  },
  {
    path: ['environment', 'cancel-stop'],
    summary: 'Withdraw a managed Mio server stop that miod has not acted on yet',
    usage: 'mio environment cancel-stop --environment <selector> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'environment'],
    notes: [...MANAGED_SERVER_NOTES]
  }
]
