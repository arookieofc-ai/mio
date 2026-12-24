import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { refreshMapEntry, setBoundedMapEntry } from '../../../shared/collections/bounded-collection'
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import {
  MioCloudSessionStorageRefusedError,
  sealedStorageRefusal
} from './profile-cloud-session-sealing'
import { isUnreadableError, writeSecureJsonFile } from '../../../shared/secure-storage/secure-file'
import type {
  MioCloudCapabilities,
  MioCloudOrgSummary,
  MioCloudSessionPersistence
} from '../../../shared/mio-profiles/mio-profiles'
import { getMioProfileDirectory } from '../profile-storage-paths'
import { allowsPlaintextMioCloudSession } from '../cloud-auth/profile-cloud-auth-config'
import {
  decodeStoredMioCloudSession,
  sealedSessionFormat,
  type PersistedEncryptedSession,
  type PersistedPlaintextSession
} from './profile-cloud-session-codec'
import { observeActiveTeamSession } from '../cloud-auth/active-team-capabilities'

export type MioCloudSession = {
  accessToken: string
  refreshToken: string
  expiresAt: number
  capabilities: MioCloudCapabilities
  organizations?: MioCloudOrgSummary[]
  /** Whose tokens these are, so a profile linked to someone else never uses them. Absent on older files. */
  identity?: MioCloudSessionIdentity
}

export type MioCloudSessionIdentity = { userId: string; cloudProfileId: string }

export type MioCloudSessionReadResult =
  | { status: 'found'; session: MioCloudSession; persistence: MioCloudSessionPersistence }
  | { status: 'missing'; persistence: 'none' }
  | { status: 'decrypt-failed'; persistence: 'none'; error: string }
  /** Unlike decrypt-failed, unreadable proves nothing and must not authorize replacement. */
  | { status: 'unreadable'; persistence: 'none'; error: string }

type CachedMioCloudSession = {
  session: MioCloudSession
  persistence: Exclude<MioCloudSessionPersistence, 'none'>
}

const memorySessions = new Map<string, CachedMioCloudSession>()
export const MAX_MEMORY_CLOUD_SESSIONS = 64

function rememberMemorySession(key: string, session: CachedMioCloudSession): void {
  setBoundedMapEntry(memorySessions, key, session, MAX_MEMORY_CLOUD_SESSIONS)
}

export function mioCloudSessionKey(profileId: string, userDataPath: string): string {
  return `${userDataPath}\0${profileId}${sessionSuffix()}`
}

function sessionSuffix(): string {
  const origin = process.env.MIO_SELF_HOSTED_URL
  return origin === undefined
    ? ''
    : `-${createHash('sha256').update(origin.trim().replace(/\/$/, '')).digest('hex')}`
}

export function getMioCloudSessionPath(profileId: string, userDataPath: string): string {
  return join(
    getMioProfileDirectory(profileId, userDataPath),
    `account-session${sessionSuffix()}.json.enc`
  )
}

// Disk may hold spent tokens: retry unsaved rotations on reads/quit until saved or superseded.
const unsavedRotations = new Map<
  string,
  { profileId: string; userDataPath: string; session: MioCloudSession }
>()

function writeMioCloudSession(
  profileId: string,
  userDataPath: string,
  session: MioCloudSession,
  requireSealed = false
): MioCloudSessionPersistence {
  const cacheKey = mioCloudSessionKey(profileId, userDataPath)
  const secrets = getSecretStore()
  // Checked at write time: the store can change while a remote sign-in waits on the browser.
  const refusal = requireSealed ? sealedStorageRefusal(secrets) : null
  if (refusal) {
    throw new MioCloudSessionStorageRefusedError(refusal)
  }
  if (secrets.isEncryptionAvailable()) {
    const encrypted: PersistedEncryptedSession = {
      version: 1,
      format: sealedSessionFormat(secrets),
      savedAt: Date.now(),
      ciphertext: secrets.encryptString(JSON.stringify(session)).toString('base64')
    }
    writeSecureJsonFile(getMioCloudSessionPath(profileId, userDataPath), encrypted)
    rememberMemorySession(cacheKey, { session, persistence: 'encrypted' })
    return 'encrypted'
  }

  if (allowsPlaintextMioCloudSession()) {
    const plaintext: PersistedPlaintextSession = {
      version: 1,
      format: 'dev-plaintext-v1',
      savedAt: Date.now(),
      session
    }
    writeSecureJsonFile(getMioCloudSessionPath(profileId, userDataPath), plaintext)
    rememberMemorySession(cacheKey, { session, persistence: 'dev-plaintext' })
    return 'dev-plaintext'
  }

  // Production refresh tokens must not fall back to plaintext; retain them in memory until restart.
  rememberMemorySession(cacheKey, { session, persistence: 'memory-only' })
  return 'memory-only'
}

export function saveMioCloudSession(
  profileId: string,
  userDataPath: string,
  session: MioCloudSession,
  options: { spentOnFailure?: boolean; requireSealed?: boolean } = {}
): MioCloudSessionPersistence {
  const key = mioCloudSessionKey(profileId, userDataPath)
  try {
    const persistence = writeMioCloudSession(
      profileId,
      userDataPath,
      session,
      options.requireSealed
    )
    unsavedRotations.delete(key)
    observeActiveTeamSession(userDataPath, profileId, session)
    return persistence
  } catch (error) {
    if (!options.spentOnFailure) {
      throw error
    }
    // Losing rotated tokens would replay spent disk tokens and risk revoking the family.
    unsavedRotations.set(key, { profileId, userDataPath, session })
    observeActiveTeamSession(userDataPath, profileId, session)
    try {
      rmSync(getMioCloudSessionPath(profileId, userDataPath), { force: true })
    } catch {
      // A spent token left on disk costs one sign-in after restart, never a loop.
    }
    return 'memory-only'
  }
}

function retryUnsavedRotation(key: string): void {
  const unsaved = unsavedRotations.get(key)
  if (!unsaved) {
    return
  }
  try {
    writeMioCloudSession(unsaved.profileId, unsaved.userDataPath, unsaved.session)
    unsavedRotations.delete(key)
  } catch {
    // Retry unsaved rotation on the next read or quit flush.
  }
}

export function flushUnsavedMioCloudSessions(): void {
  for (const key of unsavedRotations.keys()) {
    retryUnsavedRotation(key)
  }
}

export function readMioCloudSession(
  profileId: string,
  userDataPath: string
): MioCloudSessionReadResult {
  const cacheKey = mioCloudSessionKey(profileId, userDataPath)
  retryUnsavedRotation(cacheKey)
  const unsaved = unsavedRotations.get(cacheKey)
  if (unsaved) {
    return { status: 'found', session: unsaved.session, persistence: 'memory-only' }
  }
  const memorySession = refreshMapEntry(memorySessions, cacheKey)
  if (memorySession) {
    return {
      status: 'found',
      session: memorySession.session,
      persistence: memorySession.persistence
    }
  }

  const path = getMioCloudSessionPath(profileId, userDataPath)
  let raw: string
  try {
    raw = readFileSync(path, 'utf-8')
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return { status: 'missing', persistence: 'none' }
    }
    if (isUnreadableError(error)) {
      return {
        status: 'unreadable',
        persistence: 'none',
        error: 'Cannot read the saved Mio account session: the read failed.'
      }
    }
    return {
      status: 'decrypt-failed',
      persistence: 'none',
      error: 'Could not decrypt saved Mio account session.'
    }
  }

  try {
    const result = decodeStoredMioCloudSession(raw)
    if (result.status === 'found' && result.persistence !== 'none') {
      rememberMemorySession(cacheKey, { session: result.session, persistence: result.persistence })
    }
    return result
  } catch (error) {
    if (isUnreadableError(error)) {
      return {
        status: 'unreadable',
        persistence: 'none',
        error: 'Cannot read the saved Mio account session: the read failed.'
      }
    }
    return {
      status: 'decrypt-failed',
      persistence: 'none',
      error: 'Could not decrypt saved Mio account session.'
    }
  }
}

export async function readStoredTeamPolicySession(
  profileId: string,
  userDataPath: string
): Promise<MioCloudSession | undefined> {
  try {
    const contents = await readFile(getMioCloudSessionPath(profileId, userDataPath), 'utf-8')
    const result = decodeStoredMioCloudSession(contents)
    return result.status === 'found' ? result.session : undefined
  } catch {
    return undefined
  }
}

export function clearMioCloudSession(profileId: string, userDataPath: string): void {
  const key = mioCloudSessionKey(profileId, userDataPath)
  unsavedRotations.delete(key)
  memorySessions.delete(key)
  observeActiveTeamSession(userDataPath, profileId, undefined)
  rmSync(getMioCloudSessionPath(profileId, userDataPath), { force: true })
}
