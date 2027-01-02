import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import type {
  MioProfileCloudSummary,
  MioProfileSummary
} from '../../../shared/mio-profiles/mio-profiles'
import {
  bestEffortFsyncDirectorySync,
  writeDurableSecureJsonFile
} from '../../../shared/secure-storage/secure-file'
import { getMioProfileDirectory } from '../profile-storage-paths'

type ArtifactCloudCleanupMarker = {
  version: 1
  phase: 'prepared' | 'committed'
  targetIdentity: string
}

function cleanupMarkerPath(profileId: string, userDataPath: string): string {
  return join(getMioProfileDirectory(profileId, userDataPath), 'artifact-cloud-cleanup.json')
}

export function artifactCloudIdentity(cloud: MioProfileCloudSummary | undefined): string {
  return cloud
    ? JSON.stringify([cloud.userId, cloud.cloudProfileId, cloud.activeOrgId ?? ''])
    : 'local'
}

export function prepareArtifactCloudCleanup(
  profileId: string,
  userDataPath: string,
  targetCloud: MioProfileCloudSummary | undefined
): void {
  writeDurableSecureJsonFile(cleanupMarkerPath(profileId, userDataPath), {
    version: 1,
    phase: 'prepared',
    targetIdentity: artifactCloudIdentity(targetCloud)
  } satisfies ArtifactCloudCleanupMarker)
}

function readCleanupMarker(
  profileId: string,
  userDataPath: string
): ArtifactCloudCleanupMarker | null {
  const path = cleanupMarkerPath(profileId, userDataPath)
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw new Error('Artifact cloud cleanup marker could not be read safely.', { cause: error })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error('Artifact cloud cleanup marker could not be read safely.', { cause: error })
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<ArtifactCloudCleanupMarker>).version !== 1 ||
    !['prepared', 'committed'].includes(
      (parsed as Partial<ArtifactCloudCleanupMarker>).phase ?? ''
    ) ||
    typeof (parsed as Partial<ArtifactCloudCleanupMarker>).targetIdentity !== 'string'
  ) {
    throw new Error('Artifact cloud cleanup marker has an unsupported format.')
  }
  return parsed as ArtifactCloudCleanupMarker
}

export function artifactCloudCleanupNeedsCommit(
  profileId: string,
  userDataPath: string,
  targetCloud: MioProfileCloudSummary | undefined
): boolean {
  const marker = readCleanupMarker(profileId, userDataPath)
  return (
    marker?.phase === 'prepared' && marker.targetIdentity === artifactCloudIdentity(targetCloud)
  )
}

export function commitArtifactCloudCleanup(
  profileId: string,
  userDataPath: string,
  targetCloud: MioProfileCloudSummary | undefined
): void {
  const targetIdentity = artifactCloudIdentity(targetCloud)
  const marker = readCleanupMarker(profileId, userDataPath)
  if (marker?.phase !== 'prepared' || marker.targetIdentity !== targetIdentity) {
    throw new Error('Artifact cloud cleanup marker does not match the profile transition.')
  }
  writeDurableSecureJsonFile(cleanupMarkerPath(profileId, userDataPath), {
    version: 1,
    phase: 'committed',
    targetIdentity
  } satisfies ArtifactCloudCleanupMarker)
}

export function completeArtifactCloudCleanupIfCommitted(
  profileId: string,
  userDataPath: string,
  currentCloud: MioProfileCloudSummary | undefined
): void {
  const marker = readCleanupMarker(profileId, userDataPath)
  if (
    marker?.phase !== 'committed' ||
    marker.targetIdentity !== artifactCloudIdentity(currentCloud)
  ) {
    return
  }
  rmSync(cleanupMarkerPath(profileId, userDataPath), { force: true })
  bestEffortFsyncDirectorySync(getMioProfileDirectory(profileId, userDataPath))
}

function assertArtifactCloudCleanupReady(
  profileId: string,
  userDataPath: string,
  currentCloud: MioProfileCloudSummary | undefined
): void {
  const marker = readCleanupMarker(profileId, userDataPath)
  if (
    marker?.phase === 'prepared' &&
    marker.targetIdentity === artifactCloudIdentity(currentCloud)
  ) {
    throw new Error('The Mio profile transition must be retried before publishing artifacts.')
  }
}

export function prepareArtifactCloudUse(
  profile: Pick<MioProfileSummary, 'id' | 'cloud'>,
  userDataPath: string
): void {
  completeArtifactCloudCleanupIfCommitted(profile.id, userDataPath, profile.cloud)
  assertArtifactCloudCleanupReady(profile.id, userDataPath, profile.cloud)
}
