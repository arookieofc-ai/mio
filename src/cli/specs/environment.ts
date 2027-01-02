import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec } from './command-options'
import { localCommand } from './local-command'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

export const ENVIRONMENT_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('host name [--name <name>]', {
    summary: 'Show or set the name this Mio runtime reports to connected clients',
    notes: [
      'With --name, updates the answering runtime over its authenticated connection. Use an empty value to return to the detected computer name.',
      'Without --name, prints the name and platform the answering runtime reports.'
    ],
    examples: ['mio host name', 'mio host name --name build-server']
  }),
  localCommand('host list', {
    summary: 'List every machine this Mio host can target, and how to name each one',
    notes: [
      'Answers "what can I target and what do I pass" in one place: this machine, the SSH targets registered on it, and the Mio servers paired with it.',
      'The three kinds are reached differently. A paired Mio server is a connection, selected with --environment <name>. An SSH target is a machine the connected Mio host reaches, selected with --host ssh:<id>. Passing one where the other belongs is the most common way to get an empty or missing-host answer.',
      'Commands that take --host also accept any name this list prints, such as --host "this machine" or --host <ssh-target-name> (except `mio host rm`, which takes only the ssh:<target-id> form). A name two hosts share is refused with the exact flag for each.',
      'SSH rows include the detected remote platform after that target has connected (linux, darwin, or win32); disconnected or older targets report platform unknown.',
      'SSH rows also include whether the target is currently connected and its lifecycle status when known.',
      'Paired-server rows come from the pairing store and report platform unknown; ask one server directly with `mio host name --environment <name>`.',
      "SSH targets are read from this machine's own Mio runtime, so this lists that machine's targets and not another server's. Run `mio host list` on the other machine to see the targets registered there.",
      '--environment and --pairing-code are rejected rather than ignored: paired servers come from this machine\u2019s pairing store, so a routed answer would describe two machines at once.',
      'To see which of these hosts a project is set up on, run `mio project setups --environment local` for this machine and `mio project setups --environment <id>` for each paired server.'
    ],
    examples: ['mio host list', 'mio host list --json']
  }),
  localCommand('host rm --host ssh:<target-id>', {
    destructive: true,
    summary: 'Remove one saved SSH target from this Mio host',
    notes: [
      'Removes the target the same way Settings does: its connection closes, and the passive ~/.ssh/config import does not add the alias back. Restore removed hosts in Settings brings it back.',
      'Takes only the --host ssh:<target-id> form that `mio host list` prints. This machine and paired Mio servers are refused; remove a paired server with `mio environment rm`.',
      '--environment and --pairing-code are rejected rather than ignored: SSH targets are removed from this machine\u2019s own Mio runtime.'
    ],
    examples: [
      'mio host rm --host ssh:ssh-1783599077486-fyasux',
      'mio host rm --host ssh:ssh-1783599077486-fyasux --json'
    ]
  }),
  {
    path: ['environment', 'add'],
    summary: 'Save a remote Mio runtime environment from a pairing code',
    usage: 'mio environment add --name <name> --pairing-code <code> [--json]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'pairing-code', 'name'],
    examples: ['mio environment add --name work-laptop --pairing-code mio://pair?code=...']
  },
  localCommand('environment list', {
    summary: 'List saved Mio runtime environments',
    notes: [
      'Answers from this machine\u2019s pairing store. --environment and --pairing-code are rejected rather than ignored, because there is no other host that could answer.'
    ]
  }),
  localCommand('environment show --environment <selector>', {
    summary: 'Show one saved Mio runtime environment'
  }),
  localCommand('environment rm --environment <selector>', {
    destructive: true,
    summary: 'Remove one saved Mio runtime environment'
  }),
  localCommand('environment prune [--dry-run]', {
    destructive: true,
    summary: 'Clear cached state left behind by removed Mio runtime environments',
    notes: [
      'Only touches runtime hosts whose environment is no longer saved, connected, or a managed VM. Local, SSH, and saved environments are never removed.',
      '--dry-run reports what would be cleared without changing anything.'
    ],
    examples: ['mio environment prune --dry-run', 'mio environment prune']
  })
]
