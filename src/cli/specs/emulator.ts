import type { CommandSpec } from '../discovery/command-spec'
import { commandSpec, commandWithFlags } from './command-options'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

const emulatorCommand = commandWithFlags([...GLOBAL_FLAGS, 'device', 'emulator', 'worktree'])

export const EMULATOR_COMMAND_SPECS: CommandSpec[] = [
  commandSpec('emulator list [--worktree <selector>]', {
    summary: "List the worktree's attached emulator sessions (iOS and Android)"
  }),
  commandSpec('emulator devices [--worktree <selector>]', {
    summary: 'List all emulator devices/AVDs across iOS and Android'
  }),
  {
    path: ['emulator', 'attach'],
    summary: 'Attach/start helper for a device and make it active for the worktree',
    usage: 'mio emulator attach [device] [--worktree <selector>] [--focus] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree', 'focus', 'device'],
    positionalArgs: ['device']
  },
  emulatorCommand('emulator tap <x> <y> [--device <id>] [--worktree <selector>]', {
    summary: 'Tap at normalized 0..1 coords (preferred for single taps)',
    positionalArgs: ['x', 'y']
  }),
  {
    path: ['emulator', 'type'],
    summary: 'Type any text (Android without a stream: US ASCII)',
    usage: 'mio emulator type <text> [--device <id>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'text', 'device', 'emulator', 'worktree'],
    positionalArgs: ['text']
  },
  {
    path: ['emulator', 'gesture'],
    summary: 'Send a multi-point gesture sequence',
    usage: "mio emulator gesture '<json>' [--device <id>] [--worktree <selector>] [--json]",
    allowedFlags: [...GLOBAL_FLAGS, 'points', 'device', 'emulator', 'worktree'],
    positionalArgs: ['points']
  },
  emulatorCommand('emulator button <name> [--device <id>] [--worktree <selector>]', {
    summary: 'Hardware button (home, side_button, etc.)',
    positionalArgs: ['name']
  }),
  emulatorCommand('emulator rotate <orientation> [--device <id>] [--worktree <selector>]', {
    summary: 'Rotate device',
    positionalArgs: ['orientation']
  }),
  {
    path: ['emulator', 'exec'],
    summary:
      'Raw passthrough (e.g. mio emulator exec --command "tap 0.5 0.7" or "ca-debug blended on")',
    usage: 'mio emulator exec --command <cmd> [--device <id>] [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'command', 'device', 'emulator', 'worktree']
  },
  emulatorCommand('emulator kill [--device <id>] [--worktree <selector>]', {
    destructive: true,
    summary: 'Stop helper for device'
  }),
  emulatorCommand('emulator shutdown [--device <id>] [--emulator <id>] [--worktree <selector>]', {
    destructive: true,
    summary: 'Stop helper and shut down the simulator device'
  }),
  emulatorCommand('emulator install <apkPath> [--reinstall] [--device <id>]', {
    summary: 'Install an APK onto the target Android device',
    positionalArgs: ['path']
  }),
  emulatorCommand('emulator launch <package> [--activity <name>] [--device <id>]', {
    summary: 'Launch an Android app by package (and optional activity)',
    positionalArgs: ['package']
  }),
  {
    path: ['emulator', 'permissions'],
    summary: 'Grant/revoke an Android runtime permission, or reset all runtime grants',
    usage:
      'mio emulator permissions <grant|revoke> <package> <permission> [--device <id>] [--json]\n       mio emulator permissions reset [--device <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'device',
      'emulator',
      'worktree',
      'op',
      'package',
      'permission'
    ],
    positionalArgs: ['op', 'package', 'permission']
  },
  emulatorCommand('emulator ax [--device <id>] [--worktree <selector>]', {
    summary: 'Dump the accessibility tree (Android uiautomator; iOS serve-sim AX, frames 0..1)'
  }),
  emulatorCommand('emulator logcat [--lines <n>] [--device <id>] [--worktree <selector>]', {
    summary: 'Capture a one-shot logcat dump from the Android device'
  })
]
