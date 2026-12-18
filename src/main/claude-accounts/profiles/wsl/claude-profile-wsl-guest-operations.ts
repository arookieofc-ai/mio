import { lstat } from 'node:fs/promises'
import { readNodeFileWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'
import { toWindowsWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { WSL_CLAUDE_PROFILE_HELPER_FILENAME } from '../../../../shared/remote-runtime/miod-distribution/remote-bundle-artifacts'
import { runWslProcess, type WslSpec } from '../../../wsl/execution/wsl-runner'
import { runWslGuestNodeHelper } from '../../../wsl/execution/wsl-guest-node-helper'
import { describeWslProcessFailure } from '../../../wsl/execution/wsl-process-failure'
import {
  readClaudeFolderLoginAsync,
  type ClaudeFolderLogin
} from '../../sign-in/claude-account-folder'

export function guestLogin(distro: string, stateFile: string): Promise<ClaudeFolderLogin | null> {
  return readClaudeFolderLoginAsync(toWindowsWslUncPath(stateFile, distro))
}

const pointerGuard = [
  'set -eu',
  'umask 077',
  'test "${WSL_DISTRO_NAME,,}" = "${2,,}"',
  'data="${HOME%/}/.local/share/mio"',
  'dir="$data/claude-profiles"',
  'test "${1%/*}" = "$dir"',
  'test ! -L "$data"',
  'test ! -L "$dir"'
]

export async function removePointer(distro: string, pointer: string): Promise<void> {
  await runGuest(distro, {
    shell: 'bash',
    script: [...pointerGuard, 'rm -f -- "$1"'].join('\n'),
    args: [pointer, distro],
    loginPath: 'none'
  })
}

async function readPointer(path: string): Promise<string | null> {
  const entry = await lstat(path)
  if (!entry.isFile() || entry.nlink !== 1) {
    return null
  }
  const { buffer } = await readNodeFileWithinLimit(path, 4096, { regularFileOnly: true })
  return buffer.toString('utf8')
}

export async function writePointer(distro: string, pointer: string, home: string): Promise<void> {
  const current = await Promise.race([
    readPointer(toWindowsWslUncPath(pointer, distro)).catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, 2_000, null).unref())
  ])
  if (current === home) {
    return
  }
  await runGuest(distro, {
    shell: 'bash',
    script: [
      ...pointerGuard,
      'mkdir -p -- "$dir"',
      'tmp=$(mktemp -- "$1.XXXXXXXX")',
      'trap \'rm -f -- "$tmp"\' EXIT',
      'cat > "$tmp"',
      'mv -fT -- "$tmp" "$1"'
    ].join('\n'),
    args: [pointer, distro],
    input: home,
    loginPath: 'none'
  })
}

async function runGuest(distro: string, spec: WslSpec): Promise<void> {
  const result = await runWslProcess({
    ...spec,
    distro,
    timeoutMs: 15_000,
    maxOutputBytes: 256 * 1024
  })
  if (result.code !== 0 || result.timedOut) {
    throw new Error(`WSL ${distro}: ${describeWslProcessFailure(result)}`)
  }
}

export async function runWslClaudeStagingScript(
  distro: string,
  script: string,
  args: readonly string[],
  input?: string
): Promise<void> {
  await runGuest(distro, { script, args, input, loginPath: 'none' })
}

export async function runGuestProfile(
  distro: string,
  home: string,
  accountId: string,
  operation: 'setup' | 'prepare-api' | 'remove' = 'setup'
): Promise<void> {
  const report = await runWslGuestNodeHelper({
    distro,
    helperFilename: WSL_CLAUDE_PROFILE_HELPER_FILENAME,
    helperLabel: 'Claude account',
    helperArgs: [home, distro, accountId, operation],
    timeoutMs: 120_000
  })
  if (report) {
    console.warn('[claude-profile] WSL account setup was incomplete:', report)
  }
}
