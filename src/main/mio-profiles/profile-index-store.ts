import { isRecord as isObject } from '../../shared/validation/is-record'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { writeRollingFileBackup } from '../filesystem/rolling-file-backup'
import {
  bestEffortFsyncDirectorySync,
  fsyncFileSync
} from '../../shared/secure-storage/secure-file'
import {
  createDefaultLocalMioProfile,
  DEFAULT_LOCAL_MIO_PROFILE_ID,
  DEFAULT_LOCAL_MIO_PROFILE_NAME,
  MIO_PROFILE_INDEX_SCHEMA_VERSION,
  type CreateLocalMioProfileArgs,
  type CreateLocalMioProfileResult,
  type MioProfileIndex,
  type MioProfileListState,
  type MioProfileSummary
} from '../../shared/mio-profiles/mio-profiles'
import {
  getMioProfileDataFile,
  getMioProfileDirectory,
  getMioProfileIndexPath,
  getMioProfileStateDatabaseFile,
  hasMioProfileStateDatabase,
  getProfileUserDataPath
} from './profile-storage-paths'
import { copyLegacyStateToProfile } from './storage/profile-legacy-state-import'
import { supersedeCloudConnectAttempts } from './cloud-auth/profile-cloud-connect-attempts'
import { observeActiveTeamProfile } from './cloud-auth/active-team-capabilities'
import {
  restoreAgentCliLocks,
  clearPendingAgentCliLocks
} from './cloud-auth/profile-agent-cli-lock'
import { profileStateJsonExportPaths } from '../persistence/profile-state/legacy-json/profile-state-export-path'
import { hasProfileStateAuthorityMarker } from '../persistence/profile-state/database/profile-state-authority-marker'
import { profileStateDatabaseBackups } from '../persistence/profile-state/backup/profile-state-backup-path'

export type ActiveMioProfileState = {
  index: MioProfileIndex
  profile: MioProfileSummary
  dataFile: string
  stateDatabaseFile: string
  profileDirectory: string
}

function isProfileSummary(value: unknown): value is MioProfileSummary {
  if (!isObject(value)) {
    return false
  }
  const avatar = value.avatar
  const cloud = value.cloud
  return (
    typeof value.id === 'string' &&
    // Index IDs become path segments; reject traversal outside the profile directory.
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value.id) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    (value.kind === 'local' || value.kind === 'cloud-linked') &&
    typeof value.createdAt === 'number' &&
    typeof value.updatedAt === 'number' &&
    typeof value.lastOpenedAt === 'number' &&
    isObject(avatar) &&
    avatar.kind === 'initials' &&
    typeof avatar.initials === 'string' &&
    avatar.color === 'neutral' &&
    (cloud === undefined || isObject(cloud))
  )
}

function normalizeProfileIndex(raw: unknown): MioProfileIndex | null {
  if (!isObject(raw) || !Array.isArray(raw.profiles)) {
    return null
  }
  const profiles = raw.profiles.filter(isProfileSummary)
  const activeProfileId =
    typeof raw.activeProfileId === 'string' &&
    profiles.some((profile) => profile.id === raw.activeProfileId)
      ? raw.activeProfileId
      : profiles[0]?.id
  if (!activeProfileId) {
    return null
  }
  return {
    schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
    activeProfileId,
    profiles
  }
}

export function sanitizeProfileName(value: unknown, fallback = 'New Profile'): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return sliceAtCodeUnitLimit(trimmed || fallback, 80)
}

function readProfileIndexFile(indexPath: string): MioProfileIndex | null {
  try {
    return normalizeProfileIndex(JSON.parse(readFileSync(indexPath, 'utf-8')))
  } catch {
    return null
  }
}

export function readProfileIndex(indexPath: string): MioProfileIndex | null {
  // Recover from backup rather than orphan other profiles by resetting a corrupt index.
  const index = readProfileIndexFile(indexPath) ?? readProfileIndexFile(`${indexPath}.bak`)
  restoreAgentCliLocks(indexPath, index)
  return index
}

function readExistingProfileIndex(indexPath: string): MioProfileIndex | null {
  const index = readProfileIndex(indexPath)
  if (!index && (existsSync(indexPath) || existsSync(`${indexPath}.bak`))) {
    throw new Error(`Could not read active profile index ${indexPath}`)
  }
  return index
}

export function writeProfileIndex(indexPath: string, index: MioProfileIndex): void {
  mkdirSync(dirname(indexPath), { recursive: true })
  // Never replace the recovery backup with a corrupt primary index.
  if (readProfileIndexFile(indexPath)) {
    try {
      writeRollingFileBackup(indexPath, `${indexPath}.bak`)
    } catch {
      // Backup failure must not block the primary write.
    }
  }
  const tmpPath = `${indexPath}.tmp`
  writeFileSync(tmpPath, JSON.stringify(index, null, 2), 'utf-8')
  fsyncFileSync(tmpPath)
  renameSync(tmpPath, indexPath)
  clearPendingAgentCliLocks(indexPath)
  const active = index.profiles.find((profile) => profile.id === index.activeProfileId)
  if (active) {
    observeActiveTeamProfile(dirname(indexPath), active)
  }
  bestEffortFsyncDirectorySync(dirname(indexPath))
}

function createInitialProfileIndex(now = Date.now()): MioProfileIndex {
  const profile = createDefaultLocalMioProfile(now)
  return {
    schemaVersion: MIO_PROFILE_INDEX_SCHEMA_VERSION,
    activeProfileId: profile.id,
    profiles: [profile]
  }
}

export function loadOrCreateProfileIndex(userDataPath: string): MioProfileIndex {
  const indexPath = getMioProfileIndexPath(userDataPath)
  const index = readExistingProfileIndex(indexPath)
  if (index) {
    return index
  }
  const nextIndex = createInitialProfileIndex()
  writeProfileIndex(indexPath, nextIndex)
  return nextIndex
}

function getActiveProfile(index: MioProfileIndex): MioProfileSummary {
  return (
    index.profiles.find((profile) => profile.id === index.activeProfileId) ??
    index.profiles[0] ??
    createDefaultLocalMioProfile(Date.now())
  )
}

export function ensureActiveMioProfile(
  userDataPath = getProfileUserDataPath()
): ActiveMioProfileState {
  const indexPath = getMioProfileIndexPath(userDataPath)
  let index = readExistingProfileIndex(indexPath)
  let shouldWriteIndex = !existsSync(indexPath)

  if (!index) {
    index = createInitialProfileIndex()
    shouldWriteIndex = true
  }

  const activeProfile = getActiveProfile(index)
  if (activeProfile.id !== index.activeProfileId) {
    index = { ...index, activeProfileId: activeProfile.id }
    shouldWriteIndex = true
  }

  const profileDirectory = getMioProfileDirectory(activeProfile.id, userDataPath)
  mkdirSync(profileDirectory, { recursive: true })
  const profileDatabaseFile = getMioProfileStateDatabaseFile(activeProfile.id, userDataPath)
  const profileDataFile = getMioProfileDataFile(activeProfile.id, userDataPath)
  let hasRetainedProfileStateAuthority = false
  try {
    hasRetainedProfileStateAuthority =
      hasProfileStateAuthorityMarker(profileDatabaseFile) ||
      profileStateJsonExportPaths(profileDataFile).length > 0 ||
      profileStateDatabaseBackups(profileDatabaseFile).length > 0
  } catch {
    // An unreadable profile directory must never trigger a fallback copy of legacy state.
    hasRetainedProfileStateAuthority = true
  }
  if (
    activeProfile.id === DEFAULT_LOCAL_MIO_PROFILE_ID &&
    !hasMioProfileStateDatabase(activeProfile.id, userDataPath) &&
    !hasRetainedProfileStateAuthority
  ) {
    copyLegacyStateToProfile(userDataPath, activeProfile.id)
  }

  if (shouldWriteIndex) {
    writeProfileIndex(indexPath, index)
  }

  return {
    index,
    profile: activeProfile,
    dataFile: profileDataFile,
    stateDatabaseFile: profileDatabaseFile,
    profileDirectory
  }
}

// Desktop IPC only needs a snapshot. Startup owns profile creation and migration.
export async function readMioProfileListState(
  userDataPath = getProfileUserDataPath()
): Promise<MioProfileListState> {
  const indexPath = getMioProfileIndexPath(userDataPath)
  let missing = true
  for (const path of [indexPath, `${indexPath}.bak`]) {
    let index: MioProfileIndex | null
    try {
      const raw = await readFile(path, 'utf8')
      missing = false
      index = normalizeProfileIndex(JSON.parse(raw))
    } catch (error) {
      if (!isObject(error) || error.code !== 'ENOENT') {
        missing = false
      }
      continue
    }
    if (index) {
      restoreAgentCliLocks(indexPath, index)
      return { activeProfileId: index.activeProfileId, profiles: index.profiles }
    }
  }
  if (missing) {
    return createInitialProfileIndex(0)
  }
  throw new Error(`Could not read active profile index ${indexPath}`)
}

export function getMioProfileListState(
  userDataPath = getProfileUserDataPath()
): MioProfileListState {
  const { index } = ensureActiveMioProfile(userDataPath)
  return {
    activeProfileId: index.activeProfileId,
    profiles: index.profiles
  }
}

export async function createLocalMioProfile(
  args: CreateLocalMioProfileArgs = {},
  userDataPath = getProfileUserDataPath(),
  initialize?: (profileId: string) => void | Promise<void>
): Promise<CreateLocalMioProfileResult> {
  const id = `local-${randomUUID()}`
  // Publish only initialized profiles, and read the latest index after the await.
  await initialize?.(id)
  const index = loadOrCreateProfileIndex(userDataPath)
  const now = Date.now()
  const name = sanitizeProfileName(args.name)
  const profile: MioProfileSummary = {
    id,
    name,
    avatar: {
      kind: 'initials',
      initials: (name.match(/[A-Za-z0-9]/)?.[0] ?? DEFAULT_LOCAL_MIO_PROFILE_NAME[0]).toUpperCase(),
      color: 'neutral'
    },
    kind: 'local',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now
  }
  const profiles = [...index.profiles, profile]
  mkdirSync(getMioProfileDirectory(id, userDataPath), { recursive: true })
  writeProfileIndex(getMioProfileIndexPath(userDataPath), { ...index, profiles })
  return { activeProfileId: index.activeProfileId, profiles, profile }
}

export function setActiveMioProfile(
  profileId: string,
  userDataPath = getProfileUserDataPath()
): MioProfileListState {
  const index = loadOrCreateProfileIndex(userDataPath)
  const now = Date.now()
  let found = false
  const profiles = index.profiles.map((profile) => {
    if (profile.id !== profileId) {
      return profile
    }
    found = true
    return {
      ...profile,
      updatedAt: now,
      lastOpenedAt: now
    }
  })
  if (!found) {
    throw new Error('unknown_mio_profile')
  }
  const nextIndex: MioProfileIndex = {
    ...index,
    activeProfileId: profileId,
    profiles
  }
  mkdirSync(getMioProfileDirectory(profileId, userDataPath), { recursive: true })
  // A sign-in still in flight belongs to the profile being left.
  supersedeCloudConnectAttempts()
  writeProfileIndex(getMioProfileIndexPath(userDataPath), nextIndex)
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles
  }
}
