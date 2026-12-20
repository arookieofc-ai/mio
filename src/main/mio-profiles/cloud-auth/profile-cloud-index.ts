import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import type {
  MioProfileCloudSummary,
  MioProfileListState,
  MioProfileSummary
} from '../../../shared/mio-profiles/mio-profiles'
import {
  loadOrCreateProfileIndex,
  sanitizeProfileName,
  writeProfileIndex
} from '../profile-index-store'
import { getMioProfileDirectory, getMioProfileIndexPath } from '../profile-storage-paths'
import {
  artifactCloudCleanupNeedsCommit,
  commitArtifactCloudCleanup,
  completeArtifactCloudCleanupIfCommitted,
  prepareArtifactCloudCleanup
} from './profile-artifact-cloud-cleanup'

export type CreateCloudLinkedMioProfileRecordResult = MioProfileListState & {
  profile: MioProfileSummary
}

function profileInitial(name: string): string {
  return (name.match(/[A-Za-z0-9]/)?.[0] ?? 'C').toUpperCase()
}

function toCloudLinkedProfile(
  profile: MioProfileSummary,
  cloud: MioProfileCloudSummary,
  now: number
): MioProfileSummary {
  return {
    ...profile,
    kind: 'cloud-linked',
    cloud,
    updatedAt: now,
    lastOpenedAt: now
  }
}

function toLocalProfile(profile: MioProfileSummary, now: number): MioProfileSummary {
  const { cloud: _cloud, ...localProfile } = profile
  return {
    ...localProfile,
    kind: 'local',
    updatedAt: now,
    lastOpenedAt: now
  }
}

function reconcileCurrentArtifactCloudCleanup(
  profileId: string,
  userDataPath: string,
  currentCloud: MioProfileCloudSummary | undefined
): void {
  completeArtifactCloudCleanupIfCommitted(profileId, userDataPath, currentCloud)
  if (!artifactCloudCleanupNeedsCommit(profileId, userDataPath, currentCloud)) {
    return
  }
  commitArtifactCloudCleanup(profileId, userDataPath, currentCloud)
  completeArtifactCloudCleanupIfCommitted(profileId, userDataPath, currentCloud)
}

export async function createCloudLinkedMioProfileRecord(
  cloud: MioProfileCloudSummary,
  args: { name?: string },
  userDataPath: string,
  saveSession: (profileId: string) => void,
  initialize?: (profileId: string) => void | Promise<void>
): Promise<CreateCloudLinkedMioProfileRecordResult> {
  const id = `cloud-${randomUUID()}`
  // The cloud already issued this profile, so a local setup failure must not discard it.
  let initializationFailure: { error: unknown } | undefined
  try {
    await initialize?.(id)
  } catch (error) {
    initializationFailure = { error }
  }
  const index = loadOrCreateProfileIndex(userDataPath)
  const now = Date.now()
  const fallbackName = cloud.activeOrgName ?? cloud.displayName ?? cloud.email
  const name = sanitizeProfileName(args.name, fallbackName)
  const profile: MioProfileSummary = {
    id,
    name,
    avatar: {
      kind: 'initials',
      initials: profileInitial(name),
      color: 'neutral'
    },
    kind: 'cloud-linked',
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    cloud
  }
  const nextIndex = {
    ...index,
    profiles: [...index.profiles, profile]
  }
  mkdirSync(getMioProfileDirectory(id, userDataPath), { recursive: true })
  writeProfileIndex(getMioProfileIndexPath(userDataPath), nextIndex)
  saveSession(id)
  if (initializationFailure) {
    throw initializationFailure.error
  }
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles,
    profile
  }
}

export function linkMioProfileToCloud(
  profileId: string,
  cloud: MioProfileCloudSummary | undefined,
  userDataPath: string,
  options?: { recordUnexpectedSignout?: boolean }
): MioProfileListState {
  const index = loadOrCreateProfileIndex(userDataPath)
  const currentProfile = index.profiles.find((profile) => profile.id === profileId)
  if (!currentProfile) {
    throw new Error('unknown_mio_profile')
  }
  const existing = currentProfile.cloud
  let nextCloud: MioProfileCloudSummary
  if (cloud) {
    nextCloud = cloud
  } else {
    if (!options?.recordUnexpectedSignout || !existing || existing.unexpectedSignoutEventId) {
      return { activeProfileId: index.activeProfileId, profiles: index.profiles }
    }
    nextCloud = { ...existing, unexpectedSignoutEventId: randomUUID() }
  }
  let cleanupNeedsCommit = false
  if (cloud) {
    reconcileCurrentArtifactCloudCleanup(profileId, userDataPath, existing)
    cleanupNeedsCommit = artifactCloudCleanupNeedsCommit(profileId, userDataPath, cloud)
  }
  const now = Date.now()
  let found = false
  let cloudIdentityChanged = false
  const profiles = index.profiles.map((profile) => {
    if (profile.id !== profileId) {
      return profile
    }
    found = true
    cloudIdentityChanged = Boolean(
      cloud &&
      existing &&
      (existing.userId !== cloud.userId ||
        existing.cloudProfileId !== cloud.cloudProfileId ||
        (existing.activeOrgId ?? '') !== (cloud.activeOrgId ?? ''))
    )
    return cloud ? toCloudLinkedProfile(profile, nextCloud, now) : { ...profile, cloud: nextCloud }
  })
  if (!found) {
    throw new Error('unknown_mio_profile')
  }
  if (cloud && (cloudIdentityChanged || cleanupNeedsCommit)) {
    prepareArtifactCloudCleanup(profileId, userDataPath, cloud)
  }
  const nextIndex = {
    ...index,
    profiles
  }
  writeProfileIndex(getMioProfileIndexPath(userDataPath), nextIndex)
  if (cloud && (cloudIdentityChanged || cleanupNeedsCommit)) {
    commitArtifactCloudCleanup(profileId, userDataPath, cloud)
    completeArtifactCloudCleanupIfCommitted(profileId, userDataPath, cloud)
  }
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles
  }
}

export function unlinkMioProfileFromCloud(
  profileId: string,
  userDataPath: string
): MioProfileListState {
  const index = loadOrCreateProfileIndex(userDataPath)
  const currentProfile = index.profiles.find((profile) => profile.id === profileId)
  if (!currentProfile) {
    throw new Error('unknown_mio_profile')
  }
  reconcileCurrentArtifactCloudCleanup(profileId, userDataPath, currentProfile.cloud)
  const now = Date.now()
  let found = false
  const profiles = index.profiles.map((profile) => {
    if (profile.id !== profileId) {
      return profile
    }
    found = true
    return toLocalProfile(profile, now)
  })
  if (!found) {
    throw new Error('unknown_mio_profile')
  }
  prepareArtifactCloudCleanup(profileId, userDataPath, undefined)
  const nextIndex = {
    ...index,
    profiles
  }
  writeProfileIndex(getMioProfileIndexPath(userDataPath), nextIndex)
  commitArtifactCloudCleanup(profileId, userDataPath, undefined)
  completeArtifactCloudCleanupIfCommitted(profileId, userDataPath, undefined)
  return {
    activeProfileId: nextIndex.activeProfileId,
    profiles: nextIndex.profiles
  }
}
