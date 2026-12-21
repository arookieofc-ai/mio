import type { Dirent } from 'node:fs'
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import {
  WINDOWS_RM_MAX_RETRIES,
  WINDOWS_RM_RETRY_DELAY_MS
} from '../../../shared/file-write/windows-transient-lock-removal'
import { parseWslUncPath, toWindowsWslUncPath } from '../../../shared/file-access/wsl-paths'
import { runWslProcess } from '../../wsl/execution/wsl-runner'
import { confirmUnregisteredWslDistro } from '../../wsl/discovery/wsl-distro-registration-check'
import type {
  CodexAccountAddTarget,
  ManagedCodexHomeLocation
} from '../account-management/codex-account-service-types'
import { writeFileAtomicallyAsync } from '../../filesystem/atomic-file-publication-async'
import { ISOLATED_CODEX_LOGIN } from '../../codex/configuration/settings/config-settings-promotion'
import { writePrivateProviderFile } from '../../credentials/private-provider-file'
import { MERGE_PENDING_SUFFIX, removeDirectoryLink } from '../../filesystem/merged-directory-link'
import {
  CODEX_DATABASE_FILE,
  HISTORY_CLEANUP_MANIFEST,
  PRE_SHARE_DATABASES_DIR,
  SET_ASIDE_ROLLOUTS_DIR
} from '../../codex/history/shared-store/codex-account-history-cleanup-manifest'
import {
  LINKED_MANAGED_HOME_MARKER,
  MANAGED_HOME_MARKER,
  MISSING_MANAGED_HOME_MESSAGE,
  ManagedCodexHomeTemporarilyUnavailableError
} from './host-codex-managed-home-ownership'
import { prepareWslCodexHome, type CodexManagedHomePath } from './codex-managed-home-path'

const WSL_MANAGED_HOME_TIMEOUT_MS = 5_000

// Codex recorded the account's conversations under its own path in the shared index, a home
// that was busy at every launch may still hold its only copy, and a merge keeps conflicting
// copies (and set-aside rollout forms, listed in the cleanup manifest) beside the links; all of
// it outlives the login. A home that was shared (it has the manifest) keeps its own databases
// too: deleting them waits for a later release that has seen the shared store work. The prompt
// history stays as well: it may be the only copy of prompts never merged into the shared history.
const KEPT_HISTORY = [
  'history.jsonl',
  'sessions',
  'archived_sessions',
  SET_ASIDE_ROLLOUTS_DIR,
  HISTORY_CLEANUP_MANIFEST,
  PRE_SHARE_DATABASES_DIR
]
const KEEP_ON_REMOVAL_SCRIPT = [
  'set -eu',
  'home=$1',
  'root=$(readlink -f -- "${HOME%/}/.local/share/mio/codex-accounts")',
  'test "$home" = "$root/$2/home"',
  'test "$(readlink -f -- "$home")" = "$home"',
  'test -d "$home" && test -r "$home" && test -x "$home" || exit 41',
  'test ! -L "$home/.mio-managed-home" && test -f "$home/.mio-managed-home" || exit 41',
  'test "$(stat -c %h -- "$home/.mio-managed-home")" = 1',
  'test "$(cat -- "$home/.mio-managed-home")" = "$2"',
  'kept() {',
  '  case "${1##*/}" in',
  '    *.mio-profile-merge) return 0 ;;',
  `    ${KEPT_HISTORY.join(' | ')}) return 0 ;;`,
  `    *.sqlite | *.sqlite-wal | *.sqlite-shm) [ -f "$home/${HISTORY_CLEANUP_MANIFEST}" ] ;;`,
  '    *) return 1 ;;',
  '  esac',
  '}',
  // GNU rm removes a link itself, never what it points to.
  'shopt -s nullglob dotglob',
  'for entry in "$home"/*; do',
  '  if [ "$entry" = "$home/.mio-managed-home" ]; then continue; fi',
  '  kept "$entry" || rm -rf -- "$entry"',
  'done',
  'rm -f -- "$home/.mio-managed-home"',
  'rmdir -- "$home" "${home%/*}" 2>/dev/null || true'
].join('\n')

/**
 * Deletes the login and private state but keeps shared history; true when anything was kept.
 * Links are removed one by one first, so no recursive delete ever meets a Windows junction.
 */
async function removeManagedHomeKeepingSharedHistory(home: string): Promise<boolean> {
  const entries = await readdir(home, { withFileTypes: true })
  const sharedOnce = entries.some((entry) => entry.name === HISTORY_CLEANUP_MANIFEST)
  const kept = (entry: Dirent): boolean =>
    KEPT_HISTORY.includes(entry.name) ||
    entry.name.endsWith(MERGE_PENDING_SUFFIX) ||
    (sharedOnce && entry.isFile() && CODEX_DATABASE_FILE.test(entry.name))
  const marker = (entry: Dirent): boolean =>
    entry.name === MANAGED_HOME_MARKER || entry.name === LINKED_MANAGED_HOME_MARKER
  // Keep ownership provable until a retry can finish removing locked credentials.
  const removing = entries.filter((entry) => !kept(entry))
  for (const entry of removing.sort((a, b) => Number(marker(a)) - Number(marker(b)))) {
    const path = join(home, entry.name)
    if (entry.isSymbolicLink()) {
      // Never recurse through a link (a Windows junction included).
      await removeDirectoryLink(path)
      continue
    }
    await rm(path, {
      recursive: true,
      force: true,
      maxRetries: WINDOWS_RM_MAX_RETRIES,
      retryDelay: WINDOWS_RM_RETRY_DELAY_MS
    })
  }
  // Read again: history a writer created meanwhile must not fall to the whole-home removal.
  return (await readdir(home, { withFileTypes: true })).some(kept)
}

async function removeManagedHomeTree(targetPath: string): Promise<void> {
  // Retry transient Windows locks held by login descendants to avoid orphaning the home.
  await rm(targetPath, {
    recursive: true,
    force: true,
    maxRetries: WINDOWS_RM_MAX_RETRIES,
    retryDelay: WINDOWS_RM_RETRY_DELAY_MS
  })
}

export class CodexManagedHomeLifecycle {
  constructor(private readonly paths: CodexManagedHomePath) {}

  async create(
    accountId: string,
    target?: CodexAccountAddTarget
  ): Promise<ManagedCodexHomeLocation> {
    const wslHome = await this.tryCreateWslHome(accountId, target)
    if (wslHome) {
      return wslHome
    }

    const managedHomePath = join(this.paths.getRoot(), accountId, 'home')
    await mkdir(managedHomePath, { recursive: true })
    // Cleanup requires this ownership marker before deleting the home.
    await writeFile(join(managedHomePath, '.mio-managed-home'), `${accountId}\n`, 'utf-8')
    return {
      managedHomePath: await this.paths.assert(managedHomePath, accountId),
      managedHomeRuntime: 'host',
      wslDistro: null,
      wslLinuxHomePath: null
    }
  }

  async importAuthFromHome(
    sourceHome: string,
    managedHomePath: string,
    accountId: string
  ): Promise<void> {
    const trimmed = sourceHome.trim()
    if (!trimmed) {
      throw new Error('A Codex home directory path is required.')
    }
    const resolvedSourceHome = resolve(trimmed)
    let sourceAuthContents: string
    try {
      sourceAuthContents = await readFile(join(resolvedSourceHome, 'auth.json'), 'utf-8')
    } catch (error) {
      // An unreadable source cannot justify telling an authenticated user to log in again.
      if (!isDefinitiveAbsence(error)) {
        throw new ManagedCodexHomeTemporarilyUnavailableError(undefined, { cause: error })
      }
      throw new Error(
        `No Codex credentials found in ${resolvedSourceHome}. Run \`codex login\` into this directory first.`
      )
    }
    const trustedHome = await this.paths.assert(managedHomePath, accountId)
    await writeFileAtomicallyAsync(join(trustedHome, 'auth.json'), sourceAuthContents, {
      mode: 0o600
    })
  }

  async importAuthContents(
    authContents: string,
    managedHomePath: string,
    accountId: string
  ): Promise<void> {
    const trustedHome = await this.paths.assert(managedHomePath, accountId)
    const marker = join(trustedHome, ISOLATED_CODEX_LOGIN)
    await writeFileAtomicallyAsync(
      join(trustedHome, 'config.toml'),
      'model_provider = "openai"\ncli_auth_credentials_store = "file"\n',
      { mode: 0o600 }
    )
    const authPath = join(trustedHome, 'auth.json')
    if (parseWslUncPath(trustedHome)) {
      await writeFile(marker, accountId, { flag: 'wx', mode: 0o600 })
      await writeFileAtomicallyAsync(authPath, authContents, { mode: 0o600 })
    } else {
      await writePrivateProviderFile(marker, accountId)
      await writePrivateProviderFile(authPath, authContents)
    }
  }

  /** Preserve an unreadable home: rollback could destroy a successful login. */
  async removeUnlessUnproven(
    error: unknown,
    managedHomePath: string,
    accountId: string
  ): Promise<void> {
    if (error instanceof ManagedCodexHomeTemporarilyUnavailableError) {
      return
    }
    await this.remove(managedHomePath, accountId).catch((cleanupError: unknown) => {
      console.warn('[codex-accounts] Failed to clean up an incomplete login:', cleanupError)
    })
  }

  async remove(candidatePath: string, expectedAccountId: string): Promise<void> {
    let managedHomePath: string
    try {
      managedHomePath = await this.paths.assert(candidatePath, expectedAccountId)
    } catch (error) {
      const wsl = parseWslUncPath(candidatePath)
      if (
        (error instanceof Error && error.message === MISSING_MANAGED_HOME_MESSAGE) ||
        (wsl && process.platform === 'win32' && (await confirmUnregisteredWslDistro(wsl.distro)))
      ) {
        return
      }
      throw error
    }

    const wslHome = parseWslUncPath(managedHomePath)
    if (wslHome) {
      // Never walk a guest tree from Windows: a Linux link must not be followed over 9P.
      const result = await runWslProcess({
        distro: wslHome.distro,
        loginPath: 'none',
        script: KEEP_ON_REMOVAL_SCRIPT,
        args: [wslHome.linuxPath, expectedAccountId],
        shell: 'bash',
        timeoutMs: WSL_MANAGED_HOME_TIMEOUT_MS
      })
      if (result.code !== 0 || result.timedOut) {
        throw new Error(`WSL cleanup exited with ${result.timedOut ? 'a timeout' : result.code}`)
      }
      return
    }

    if (await removeManagedHomeKeepingSharedHistory(managedHomePath)) {
      return
    }
    await removeManagedHomeTree(managedHomePath)

    // Remove only an empty account directory; a sibling may hold history.
    await rmdir(dirname(managedHomePath)).catch(() => {})
  }

  private async tryCreateWslHome(
    accountId: string,
    target?: CodexAccountAddTarget
  ): Promise<ManagedCodexHomeLocation | null> {
    if (target?.runtime !== 'wsl') {
      return null
    }
    if (process.platform !== 'win32') {
      throw new Error('WSL accounts require a Windows host.')
    }
    const requestedDistro = target.wslDistro?.trim() || undefined
    const info = await runWslProcess({
      distro: requestedDistro,
      loginPath: 'none',
      script: 'printf "%s\\n%s\\n" "$WSL_DISTRO_NAME" "$HOME"',
      shell: 'bash',
      timeoutMs: WSL_MANAGED_HOME_TIMEOUT_MS
    })
    if (info.code !== 0 || info.timedOut) {
      throw new Error('Could not resolve the active WSL home directory for Codex login.')
    }
    const [rawDistro, rawHome] = info.stdout
      .replaceAll(String.fromCharCode(0), '')
      .split(/\r?\n/)
      .map((line) => line.trim())
    const distro = requestedDistro || rawDistro
    const home = rawHome
    if (!distro || !home?.startsWith('/')) {
      throw new Error('Could not resolve the active WSL home directory for Codex login.')
    }

    const linuxPath = `${home.replace(/\/$/, '')}/.local/share/mio/codex-accounts/${accountId}/home`
    await prepareWslCodexHome(distro, linuxPath, accountId, 'create')
    const managedHomePath = toWindowsWslUncPath(linuxPath, distro)
    try {
      return {
        managedHomePath: await this.paths.assert(managedHomePath, accountId),
        managedHomeRuntime: 'wsl',
        wslDistro: distro,
        wslLinuxHomePath: linuxPath
      }
    } catch (error) {
      await this.removeUnlessUnproven(error, managedHomePath, accountId)
      throw error
    }
  }
}
