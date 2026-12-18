import { mkdirSync } from 'node:fs'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { buildPosixStdoutFence } from '../../../shared/shell/launch/posix-stdout-fence'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  parseWslUncPath,
  toWindowsWslUncPath,
  windowsDrivePathToLinux
} from '../../../shared/file-access/wsl-paths'
import type { CodexManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { getSystemCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import { runWslProcess } from '../../wsl/execution/wsl-runner'
import { assertOwnedHostCodexManagedHomePath } from './host-codex-managed-home-ownership'

const WSL_MANAGED_HOME_TIMEOUT_MS = 5_000

/** Create only the current guest user's account home. Never take over an existing directory. */
export async function prepareWslCodexHome(
  distro: string,
  linuxPath: string,
  accountId: string,
  operation: 'create' | 'reauthenticate'
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]+$/.test(accountId) || !distro || /[\\/]/.test(distro)) {
    throw new Error('Invalid WSL Codex account location.')
  }
  const result = await runWslProcess({
    distro,
    loginPath: 'none',
    shell: 'bash',
    args: [linuxPath, accountId, operation, distro],
    script: [
      'set -euo pipefail',
      'umask 077',
      'test "${WSL_DISTRO_NAME,,}" = "${4,,}"',
      'root="${HOME%/}/.local/share/mio/codex-accounts"',
      'test "$1" = "$root/$2/home"',
      'test ! -L "$root" && test ! -L "$root/$2" && test ! -L "$1" || exit 41',
      'mkdir -p -- "$root"',
      'if [ "$3" = create ]; then mkdir -- "$root/$2"; else mkdir -p -- "$root/$2"; fi',
      'if [ "$3" = reauthenticate ] && [ -e "$1" ]; then exit 0; fi',
      'mkdir -- "$1"',
      'set -C',
      'printf "%s\\n" "$2" > "$1/.mio-managed-home"'
    ].join('\n'),
    timeoutMs: WSL_MANAGED_HOME_TIMEOUT_MS
  })
  if (result.code !== 0 || result.timedOut) {
    throw new Error(`Could not prepare the managed Codex home in WSL ${distro}.`)
  }
}

/** Keep drvfs homes on the distro share and reject conflicting saved paths before any I/O. */
export function managedWslCodexHomePath(account: CodexManagedAccount): string | null {
  if (account.managedHomeRuntime === 'host') {
    return null
  }
  const unc = parseWslUncPath(account.managedHomePath)
  const distro = account.wslDistro?.trim() || unc?.distro
  const linuxPath =
    account.managedHomeRuntime === 'wsl' && account.managedHomePath.startsWith('/')
      ? account.managedHomePath
      : null
  const path = unc?.linuxPath ?? windowsDrivePathToLinux(account.managedHomePath) ?? linuxPath
  if (
    !distro ||
    /[\\/]/.test(distro) ||
    !path ||
    path.startsWith('//') ||
    (unc && unc.distro.toLowerCase() !== distro.toLowerCase()) ||
    (account.wslLinuxHomePath && account.wslLinuxHomePath !== path) ||
    !/^[a-zA-Z0-9_-]+$/.test(account.id) ||
    path.split('/').some((part) => part === '..' || part === '.') ||
    !path.endsWith(`/.local/share/mio/codex-accounts/${account.id}/home`)
  ) {
    return null
  }
  return toWindowsWslUncPath(path, distro)
}

/** Runs a bash check in the distro, off the main thread and without the user's rc files; returns its fenced stdout. */
export type ValidateWslPath = (distro: string, script: string) => Promise<string>

const validateWslPathInDistro: ValidateWslPath = async (distro, script) => {
  // Fenced although no rc file runs here, so a stray line can never be read as the path.
  const fence = buildPosixStdoutFence(script, 'WSL')
  const result = await runWslProcess({
    distro,
    loginPath: 'none',
    script: fence.command,
    shell: 'bash',
    timeoutMs: WSL_MANAGED_HOME_TIMEOUT_MS
  })
  const payload = fence.readStdout(result.stdout)
  if (result.code !== 0 || result.timedOut || payload === null) {
    throw new Error(`The managed Codex home check in WSL ${distro} failed.`)
  }
  return payload
}

export class CodexManagedHomePath {
  constructor(private readonly validateWslPath: ValidateWslPath = validateWslPathInDistro) {}

  getRoot(): string {
    const root = join(getAppEnvironment().getPath('userData'), 'codex-accounts')
    mkdirSync(root, { recursive: true })
    return root
  }

  assertHostOwnership(candidatePath: string, expectedAccountId: string): string {
    return assertOwnedHostCodexManagedHomePath({
      candidatePath,
      managedAccountsRoot: join(getAppEnvironment().getPath('userData'), 'codex-accounts'),
      systemCodexHomePath: getSystemCodexHomePath(),
      expectedAccountId
    })
  }

  async ensureForReauthentication(account: CodexManagedAccount): Promise<string> {
    if (account.managedHomeRuntime === 'wsl' || parseWslUncPath(account.managedHomePath)) {
      const path = managedWslCodexHomePath(account)
      const wslInfo = path && parseWslUncPath(path)
      if (process.platform !== 'win32' || !path || !wslInfo) {
        throw new Error('The Codex home does not belong to this WSL account.')
      }
      await this.ensureExpectedWslHome(account, wslInfo)
      return this.assert(path, account.id)
    }

    try {
      return await this.assert(account.managedHomePath, account.id)
    } catch (error) {
      if (!this.isMissingHomeError(error)) {
        throw error
      }
      return this.recreateExpectedHostHome(account, error)
    }
  }

  /** Host and mounted homes are checked synchronously; a Windows WSL home's check runs in its distro. */
  assert(candidatePath: string, expectedAccountId?: string): string | Promise<string> {
    const wslInfo = parseWslUncPath(candidatePath)
    if (!wslInfo) {
      return assertOwnedHostCodexManagedHomePath({
        candidatePath,
        managedAccountsRoot: this.getRoot(),
        systemCodexHomePath: getSystemCodexHomePath(),
        expectedAccountId
      })
    }
    if (
      (expectedAccountId !== undefined && !/^[a-zA-Z0-9_-]+$/.test(expectedAccountId)) ||
      !wslInfo.linuxPath.includes('/.local/share/mio/codex-accounts/') ||
      !wslInfo.linuxPath.endsWith('/home')
    ) {
      throw new Error('Managed WSL Codex home is outside Mio account storage.')
    }
    if (
      expectedAccountId !== undefined &&
      !wslInfo.linuxPath.endsWith(`/.local/share/mio/codex-accounts/${expectedAccountId}/home`)
    ) {
      throw new Error('Managed WSL Codex home does not match its persisted account ID.')
    }
    if (process.platform === 'win32') {
      return this.assertWindowsWslPath(wslInfo, expectedAccountId)
    }
    return this.assertMountedWslPath(candidatePath, wslInfo.linuxPath, expectedAccountId)
  }

  private async recreateExpectedHostHome(
    account: CodexManagedAccount,
    originalError: unknown
  ): Promise<string> {
    const expectedPath = join(this.getRoot(), account.id, 'home')
    if (!this.pathsEqual(account.managedHomePath, expectedPath)) {
      throw originalError
    }
    // Recreate missing homes only at this account's exact persisted Mio path.
    await mkdir(expectedPath, { recursive: true })
    await writeFile(join(expectedPath, '.mio-managed-home'), `${account.id}\n`, 'utf-8')
    return this.assert(expectedPath, account.id)
  }

  private async ensureExpectedWslHome(
    account: CodexManagedAccount,
    wslInfo: { distro: string; linuxPath: string }
  ): Promise<void> {
    if (
      account.managedHomeRuntime !== 'wsl' ||
      account.wslDistro?.trim().toLowerCase() !== wslInfo.distro.toLowerCase() ||
      account.wslLinuxHomePath !== wslInfo.linuxPath ||
      !wslInfo.linuxPath.endsWith(`/.local/share/mio/codex-accounts/${account.id}/home`)
    ) {
      return
    }
    await prepareWslCodexHome(wslInfo.distro, wslInfo.linuxPath, account.id, 'reauthenticate')
  }

  private async assertWindowsWslPath(
    wslInfo: { distro: string; linuxPath: string },
    expectedAccountId?: string
  ): Promise<string> {
    try {
      const canonicalLinuxPath = (
        await this.validateWslPath(
          wslInfo.distro,
          [
            'set -euo pipefail',
            `candidate=${quotePosixShell(wslInfo.linuxPath)}`,
            `distro=${quotePosixShell(wslInfo.distro)}`,
            'test "${WSL_DISTRO_NAME,,}" = "${distro,,}"',
            'managed_root="${HOME%/}/.local/share/mio/codex-accounts"',
            'test ! -L "$managed_root" && test ! -L "${candidate%/*}" && test ! -L "$candidate" || exit 41',
            'candidate_real=$(readlink -m -- "$candidate")',
            'test ! -L "$candidate_real/.mio-managed-home"',
            'managed_root_real=$(readlink -f -- "$managed_root")',
            'test -f "$candidate_real/.mio-managed-home"',
            'test "$(stat -c %h -- "$candidate_real/.mio-managed-home")" = 1',
            ...(expectedAccountId === undefined
              ? [
                  'case "$candidate_real" in "$managed_root_real"/*/home) printf "%s\\n" "$candidate_real" ;; *) exit 35 ;; esac'
                ]
              : [
                  `expected_marker=${quotePosixShell(expectedAccountId)}`,
                  'test "$candidate" = "$managed_root/$expected_marker/home"',
                  'test "$candidate_real" = "$managed_root_real/$expected_marker/home"',
                  'test "$(cat "$candidate_real/.mio-managed-home")" = "$expected_marker"',
                  'printf "%s\\n" "$candidate_real"'
                ])
          ].join('\n')
        )
      ).trim()
      if (!canonicalLinuxPath) {
        throw new Error('Managed Codex home directory does not exist on disk.')
      }
      return toWindowsWslUncPath(canonicalLinuxPath, wslInfo.distro)
    } catch (error) {
      throw new Error('Managed WSL Codex home is outside Mio account storage.', {
        cause: error
      })
    }
  }

  private async assertMountedWslPath(
    candidatePath: string,
    linuxPath: string,
    expectedAccountId?: string
  ): Promise<string> {
    if (linuxPath.split('/').includes('..')) {
      throw new Error('Managed WSL Codex home is outside Mio account storage.')
    }
    const pathPresent = await access(candidatePath).then(
      () => true,
      () => false
    )
    if (!pathPresent) {
      throw new Error('Managed Codex home directory does not exist on disk.')
    }
    const markerPath = join(candidatePath, '.mio-managed-home')
    const markerPresent = await access(markerPath).then(
      () => true,
      () => false
    )
    if (!markerPresent) {
      throw new Error('Managed Codex home is missing Mio ownership marker.')
    }
    if (
      expectedAccountId !== undefined &&
      (await readFile(markerPath, 'utf-8')).trim() !== expectedAccountId
    ) {
      throw new Error('Managed WSL Codex home ownership marker does not match its account ID.')
    }
    return candidatePath
  }

  private isMissingHomeError(error: unknown): boolean {
    return (
      error instanceof Error &&
      error.message === 'Managed Codex home directory does not exist on disk.'
    )
  }

  private pathsEqual(left: string, right: string): boolean {
    const resolvedLeft = resolve(left)
    const resolvedRight = resolve(right)
    return process.platform === 'win32'
      ? resolvedLeft.toLowerCase() === resolvedRight.toLowerCase()
      : resolvedLeft === resolvedRight
  }
}
