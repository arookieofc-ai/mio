import { access, mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { DEV_COMMAND_NAME, DEV_LAUNCHER_DIR } from '../installation/cli-install-constants'
import {
  escapeWindowsBatchValue,
  isAbsoluteForPlatform
} from '../command-paths/cli-install-path-format'
import { quotePosixShellDoubleQuotedApostrophe } from '../../../shared/shell/launch/shell-argument-quoting'

export async function ensureDevLauncher(args: {
  platform: NodeJS.Platform
  userDataPath: string
  execPath: string
  cliEntryPath: string
  commandName: string
}): Promise<string | null> {
  if (
    !isAbsoluteForPlatform(args.platform, args.execPath) ||
    !isAbsolute(args.cliEntryPath) ||
    !(await access(args.cliEntryPath).then(
      () => true,
      () => false
    ))
  ) {
    return null
  }

  const launcherPath = join(
    args.userDataPath,
    ...DEV_LAUNCHER_DIR,
    args.platform === 'win32' ? `${args.commandName}.cmd` : args.commandName
  )
  await mkdir(dirname(launcherPath), { recursive: true })

  // Why: dev builds lack the packaged resources/bin launcher, so generate one in userData to validate the flow.
  const content =
    args.platform === 'win32'
      ? buildWindowsDevLauncher(args.execPath, args.cliEntryPath, args.userDataPath)
      : buildUnixCliLauncher(args.execPath, args.cliEntryPath, args.userDataPath)
  await writeFile(launcherPath, content, {
    encoding: 'utf8',
    mode: args.platform === 'win32' ? undefined : 0o755
  })
  if (args.commandName === DEV_COMMAND_NAME && args.platform !== 'win32') {
    // Why: dev PTYs prepend this dir to PATH, so keep a local `mio` alias without claiming the global command.
    await writeFile(join(dirname(launcherPath), 'mio'), content, {
      encoding: 'utf8',
      mode: 0o755
    })
  }
  return launcherPath
}

export function buildUnixCliLauncher(
  execPathValue: string,
  cliEntryPath: string,
  userDataPath: string,
  runtime: 'electron' | 'node' = 'electron'
): string {
  if (runtime === 'node') {
    return `#!/usr/bin/env sh
set -eu
export MIO_USER_DATA_PATH=${quotePosixShellDoubleQuotedApostrophe(userDataPath)}
unset NODE_OPTIONS NODE_REPL_EXTERNAL_MODULE ELECTRON_RUN_AS_NODE
exec ${quotePosixShellDoubleQuotedApostrophe(execPathValue)} ${quotePosixShellDoubleQuotedApostrophe(cliEntryPath)} "$@"
`
  }
  return `#!/usr/bin/env bash
set -euo pipefail
ELECTRON=${quotePosixShellDoubleQuotedApostrophe(execPathValue)}
CLI=${quotePosixShellDoubleQuotedApostrophe(cliEntryPath)}
export MIO_USER_DATA_PATH=${quotePosixShellDoubleQuotedApostrophe(userDataPath)}
if [ -z "\${MIO_APP_EXECUTABLE:-}" ]; then
  export MIO_APP_EXECUTABLE="$ELECTRON"
  export MIO_APP_EXECUTABLE_NEEDS_APP_ROOT=1
fi
export MIO_NODE_OPTIONS="\${NODE_OPTIONS-}"
export MIO_NODE_REPL_EXTERNAL_MODULE="\${NODE_REPL_EXTERNAL_MODULE-}"
unset NODE_OPTIONS
unset NODE_REPL_EXTERNAL_MODULE
ELECTRON_RUN_AS_NODE=1 exec "$ELECTRON" "$CLI" "$@"
`
}

export function buildWindowsDevLauncher(
  execPathValue: string,
  cliEntryPath: string,
  userDataPath: string
): string {
  return `@echo off
setlocal DisableDelayedExpansion
set "ELECTRON=${escapeWindowsBatchValue(execPathValue)}"
set "CLI=${escapeWindowsBatchValue(cliEntryPath)}"
set "MIO_USER_DATA_PATH=${escapeWindowsBatchValue(userDataPath)}"
setlocal EnableDelayedExpansion
if not defined MIO_APP_EXECUTABLE (
  set "MIO_APP_EXECUTABLE=!ELECTRON!"
  set "MIO_APP_EXECUTABLE_NEEDS_APP_ROOT=1"
)
set "MIO_NODE_OPTIONS=!NODE_OPTIONS!"
set "MIO_NODE_REPL_EXTERNAL_MODULE=!NODE_REPL_EXTERNAL_MODULE!"
setlocal DisableDelayedExpansion
set NODE_OPTIONS=
set NODE_REPL_EXTERNAL_MODULE=
set ELECTRON_RUN_AS_NODE=1
"%ELECTRON%" "%CLI%" %*
`
}

export function buildWindowsForwarder(launcherPath: string): string {
  return `@echo off
setlocal DisableDelayedExpansion
set "MIO_LAUNCHER=${escapeWindowsBatchValue(launcherPath)}"
"%MIO_LAUNCHER%" %*
`
}

export function extractManagedUnixLauncherTarget(content: string): string | null {
  if (
    !content.includes('ELECTRON_RUN_AS_NODE=1') ||
    !content.includes('MIO_NODE_OPTIONS') ||
    !content.includes('NODE_REPL_EXTERNAL_MODULE')
  ) {
    return null
  }

  const cliPath = extractShellAssignment(content, 'CLI')
  if (!cliPath) {
    return null
  }

  // Why: only Mio's compiled CLI entrypoints count as managed; arbitrary Electron-launching scripts stay conflicts.
  return /(?:^|[/\\])(?:out|app\.asar\.unpacked[/\\]out)[/\\]cli[/\\]index\.js$/.test(cliPath)
    ? cliPath
    : null
}

export function extractShellAssignment(content: string, name: string): string | null {
  const match = new RegExp(`^${name}=('([^']*)'|"([^"]*)"|([^\\n]+))$`, 'm').exec(content)
  if (!match) {
    return null
  }
  return (match[2] ?? match[3] ?? match[4] ?? '').trim()
}
