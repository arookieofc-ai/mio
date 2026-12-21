import { randomUUID } from 'node:crypto'
import { chmod, copyFile, lstat, mkdir, readFile, rm } from 'node:fs/promises'
import { basename, dirname, join, posix } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { parseWslUncPath, toWindowsWslPath } from '../../../shared/file-access/wsl-paths'
import {
  WINDOWS_RM_MAX_RETRIES,
  WINDOWS_RM_RETRY_DELAY_MS
} from '../../../shared/file-write/windows-transient-lock-removal'
import { stripByteOrderMark } from '../../../shared/text/byte-order-mark'
import { withClaudeGlobalConfigLock } from '../../claude/configuration/claude-global-config-lock'
import { runWslClaudeStagingScript } from '../profiles/wsl/claude-profile-wsl-guest-operations'
import type { ClaudeAccountFolder } from '../runtime-auth-service'
import type { ClaudeAccountSelectionTarget } from '../selection/runtime-selection'
import { deleteClaudeKeychainCredentials } from '../runtime-auth/keychain'
import { claudeStateFileAsync, invalidateClaudeFolderLoginCache } from './claude-account-folder'
import {
  isPlainRecord,
  transferStagedClaudeCredentials,
  writeGuestSecretFile,
  writeSecretFileAtomically
} from './claude-reauth-credentials'

const REAUTH_STAGING_PREFIX = '.reauth-'
const SETTINGS_FILE = 'settings.json'

export async function readClaudeStateObject(
  filePath: string
): Promise<Record<string, unknown> | null> {
  const raw = await readFile(filePath, 'utf8')
  try {
    const parsed: unknown = JSON.parse(stripByteOrderMark(raw))
    return isPlainRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** Resolve the concrete WSL distro even for legacy saved rows with null `wslDistro`. */
function resolveWslDistro(
  folder: ClaudeAccountFolder,
  target: ClaudeAccountSelectionTarget
): string | null {
  if (target.runtime !== 'wsl') {
    return null
  }
  const distro = target.wslDistro?.trim() || parseWslUncPath(folder.readPath)?.distro || null
  if (!distro) {
    throw new Error('Choose a WSL distro before signing in.')
  }
  return distro
}

async function invalidateStagingCache(readPath: string): Promise<void> {
  const stateFile = await claudeStateFileAsync(readPath).catch(() => null)
  if (stateFile) {
    invalidateClaudeFolderLoginCache(stateFile)
  }
}

async function removeHostStagingDir(dirPath: string): Promise<void> {
  await invalidateStagingCache(dirPath)
  await deleteClaudeKeychainCredentials(dirPath).catch((error: unknown) => {
    console.warn('[claude-accounts] Could not remove staged Keychain credentials:', error)
  })
  await rm(dirPath, {
    recursive: true,
    force: true,
    maxRetries: WINDOWS_RM_MAX_RETRIES,
    retryDelay: WINDOWS_RM_RETRY_DELAY_MS
  })
}

/** Create an isolated sibling folder so a refused or failed re-auth never touches the saved login. */
export async function createClaudeReauthStagingFolder(
  realFolder: ClaudeAccountFolder,
  target: ClaudeAccountSelectionTarget
): Promise<ClaudeAccountFolder> {
  const dirName = `${REAUTH_STAGING_PREFIX}${randomUUID()}`
  const wslDistro = resolveWslDistro(realFolder, target)
  if (wslDistro) {
    const parent = posix.dirname(realFolder.configDir)
    const staging = posix.join(parent, dirName)
    await runWslClaudeStagingScript(
      wslDistro,
      'mkdir -m 700 -- "$1" && if [ -f "$2" ] && [ ! -L "$2" ]; then cp -- "$2" "$3" || { rm -rf -- "$1"; exit 1; }; fi',
      [staging, posix.join(realFolder.configDir, SETTINGS_FILE), posix.join(staging, SETTINGS_FILE)]
    )
    return { configDir: staging, readPath: toWindowsWslPath(staging, wslDistro) }
  }
  const parentDir = dirname(realFolder.readPath)
  const stagingDir = join(parentDir, dirName)
  await mkdir(stagingDir, { mode: 0o700 })
  if (process.platform !== 'win32') {
    await chmod(stagingDir, 0o700)
  }
  const realSettings = join(realFolder.readPath, SETTINGS_FILE)
  await lstat(realSettings)
    .then((s) => (s.isFile() ? copyFile(realSettings, join(stagingDir, SETTINGS_FILE)) : undefined))
    .catch((e: unknown) => {
      if (!isDefinitiveAbsence(e)) {
        console.warn('[claude-accounts] Could not copy settings.json to staging folder:', e)
      }
    })
  return { configDir: stagingDir, readPath: stagingDir }
}

export async function removeClaudeReauthStagingFolder(
  stagingFolder: ClaudeAccountFolder,
  target: ClaudeAccountSelectionTarget
): Promise<void> {
  const wslDistro = resolveWslDistro(stagingFolder, target)
  if (wslDistro) {
    await invalidateStagingCache(stagingFolder.readPath)
    if (posix.basename(stagingFolder.configDir).startsWith(REAUTH_STAGING_PREFIX)) {
      await runWslClaudeStagingScript(wslDistro, 'rm -rf -- "$1"', [stagingFolder.configDir])
    }
    return
  }
  if (basename(stagingFolder.readPath).startsWith(REAUTH_STAGING_PREFIX)) {
    await removeHostStagingDir(stagingFolder.readPath)
  }
}

/** Promote a validated staging login (credentials + oauthAccount) into the real account folder. */
export async function commitClaudeReauthStagingFolder(
  stagingFolder: ClaudeAccountFolder,
  realFolder: ClaudeAccountFolder,
  target: ClaudeAccountSelectionTarget,
  preserveExistingCredentials: boolean
): Promise<void> {
  const wslDistro = resolveWslDistro(realFolder, target)
  const stagingStateFile = await claudeStateFileAsync(stagingFolder.readPath)
  const stagingState = await readClaudeStateObject(stagingStateFile)
  if (!stagingState || !isPlainRecord(stagingState.oauthAccount)) {
    throw new Error('Claude login completed, but Mio could not read the new account state.')
  }
  const nextOAuth = stagingState.oauthAccount
  const realStateFile = await claudeStateFileAsync(realFolder.readPath)
  const rollback = await transferStagedClaudeCredentials(
    stagingFolder,
    realFolder,
    wslDistro,
    preserveExistingCredentials
  )
  try {
    const outcome = await withClaudeGlobalConfigLock(realStateFile, async () => {
      const entry = await lstat(realStateFile).catch((error: unknown) => {
        if (!isDefinitiveAbsence(error)) {
          throw error
        }
        return null
      })
      if (entry && !entry.isFile()) {
        throw new Error('Claude account state must be a regular file.')
      }
      const current = entry ? await readClaudeStateObject(realStateFile) : null
      if (current && JSON.stringify(current.oauthAccount) === JSON.stringify(nextOAuth)) {
        return
      }
      const merged =
        current && Object.keys(current).length
          ? { ...current, oauthAccount: nextOAuth }
          : stagingState
      const json = `${JSON.stringify(merged, null, 2)}\n`
      return wslDistro
        ? writeGuestSecretFile(
            wslDistro,
            posix.join(realFolder.configDir, basename(realStateFile)),
            json
          )
        : writeSecretFileAtomically(realStateFile, Buffer.from(json, 'utf8'))
    })
    if (outcome === 'locked') {
      throw new Error('Claude account state is locked. Try again.')
    }
  } catch (error) {
    await rollback().catch((e: unknown) =>
      console.warn('[claude-accounts] Could not restore credentials after state update failed:', e)
    )
    throw error
  } finally {
    invalidateClaudeFolderLoginCache(realStateFile)
    invalidateClaudeFolderLoginCache(stagingStateFile)
  }
}
