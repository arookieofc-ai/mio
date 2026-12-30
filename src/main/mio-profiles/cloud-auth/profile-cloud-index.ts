import { getGoverningTeamCapabilities } from '../../../shared/mio-profiles/mio-cloud-team-policy'
import type { MioCloudCapabilities } from '../../../shared/mio-profiles/mio-cloud-capabilities'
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
import { retainAgentCliLock, hasPendingAgentCliLock } from './profile-agent-cli-lock'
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

function withAgentCliLock(
  profileId: string,
  cloud: MioProfileCloudSummary,
  caps?: MioCloudCapabilities,
  previous?: MioProfileCloudSummary
): MioProfileCloudSummary {
  const { lastAgentCliLock: _ignored, ...summary } = cloud
  const { userId, cloudProfileId } = summary
  const prior =
    previous?.userId === userId && previous.cloudProfileId === cloudProfileId
      ? previous.lastAgentCliLock
      : undefined
  const team = getGoverningTeamCapabilities(caps)
  if (caps?.refreshedAtSource !== 'server' || (caps.flags.team_settings && !team)) {
    return prior ? { ...summary, lastAgentCliLock: prior } : summary
  }
  const mode = team ? (team.teamPolicy?.agentCliUpdateMode ?? 'unknown') : 'not_governed'
  return { ...summary, lastAgentCliLock: { profileId, userId, cloudProfileId, mode } }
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
  args: { name?: string; capabilities?: MioCloudCapabilities },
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
    cloud: withAgentCliLock(id, cloud, args.capabilities)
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
  caps?: MioCloudCapabilities,
  options?: { recordUnexpectedSignout?: boolean }
): MioProfileListState {
  const index = loadOrCreateProfileIndex(userDataPath)
  const currentProfile = index.profiles.find((profile) => profile.id === profileId)
  if (!currentProfile) {
    throw new Error('unknown_mio_profile')
  }
  const existing = currentProfile.cloud
  const target = cloud ?? existing
  if (!target) {
    return { activeProfileId: index.activeProfileId, profiles: index.profiles }
  }
  const withLock = withAgentCliLock(profileId, target, caps, existing)
  const recordUnexpectedSignout = !cloud && options?.recordUnexpectedSignout === true
  const existingSignoutEventId = existing?.unexpectedSignoutEventId || undefined
  const linked = recordUnexpectedSignout
    ? { ...withLock, unexpectedSignoutEventId: existingSignoutEventId ?? randomUUID() }
    : withLock
  const indexPath = getMioProfileIndexPath(userDataPath)
  if (
    !cloud &&
    (!recordUnexpectedSignout || existingSignoutEventId !== undefined) &&
    linked.lastAgentCliLock?.mode === existing?.lastAgentCliLock?.mode &&
    !hasPendingAgentCliLock(indexPath, profileId)
  ) {
    return { activeProfileId: index.activeProfileId, profiles: index.profiles }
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
    return cloud ? toCloudLinkedProfile(profile, linked, now) : { ...profile, cloud: linked }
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
  try {
    writeProfileIndex(indexPath, nextIndex)
  } catch (error) {
    if (linked.lastAgentCliLock) {
      retainAgentCliLock(
        indexPath,
        currentProfile,
        linked.lastAgentCliLock,
        profileId === index.activeProfileId
      )
    }
    throw error
  }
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
