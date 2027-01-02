import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import { writeDurableSecureJsonFile } from '../../shared/secure-storage/secure-file'
import {
  serializeArtifactFileChange,
  writeArtifactFileWhileCurrent
} from './artifact-guarded-secure-write'
import { getMioProfileDirectory } from '../mio-profiles/profile-storage-paths'
import { pruneRecords, type ArtifactShareRecord } from './artifact-share-record-retention'
import {
  artifactSharesPrunedOnRead,
  parseArtifactShareRecordFile,
  type ArtifactShareRecordFile,
  type PreserveExpired
} from './artifact-share-record-file'

export type { ArtifactShareScope } from './artifact-share-record-retention'

function recordPath(profileId: string, userDataPath: string): string {
  return join(getMioProfileDirectory(profileId, userDataPath), 'artifact-shares.json')
}

function readRecords(
  profileId: string,
  userDataPath: string,
  preserveExpired?: PreserveExpired,
  pruneExpired = true
): ArtifactShareRecordFile {
  let text: string | undefined
  try {
    text = readFileSync(recordPath(profileId, userDataPath), 'utf8')
  } catch (error) {
    if (errnoCodeOrUnknown(error) !== 'ENOENT') {
      throw new Error('Artifact share records could not be read safely.', { cause: error })
    }
  }
  return parseArtifactShareRecordFile(text, preserveExpired, pruneExpired)
}

async function readRecordsAsync(
  profileId: string,
  userDataPath: string,
  preserveExpired?: PreserveExpired
): Promise<ArtifactShareRecordFile> {
  let text: string | undefined
  try {
    text = await readFile(recordPath(profileId, userDataPath), 'utf8')
  } catch (error) {
    if (errnoCodeOrUnknown(error) !== 'ENOENT') {
      throw new Error('Artifact share records could not be read safely.', { cause: error })
    }
  }
  return parseArtifactShareRecordFile(text, preserveExpired, true)
}

/** Read, change and write the record file one change at a time. `assertCurrent` holds the
 *  change to the account and record lifecycle it started under, before it reads and as it
 *  publishes, so a sign-out's clear is never undone by a change queued before it. */
function changeRecords(
  profileId: string,
  userDataPath: string,
  assertCurrent: () => void,
  options: {
    durable: boolean
    preserveExpired?: PreserveExpired
  },
  change: (records: ArtifactShareRecordFile) => boolean
): Promise<void> {
  const path = recordPath(profileId, userDataPath)
  return serializeArtifactFileChange(path, async () => {
    assertCurrent()
    const records = await readRecordsAsync(profileId, userDataPath, options.preserveExpired)
    if (change(records) || artifactSharesPrunedOnRead.has(records)) {
      const contents = JSON.stringify(records, null, 2)
      await writeArtifactFileWhileCurrent(path, contents, options.durable, assertCurrent, false)
    }
  })
}

export function saveArtifactShareRecord(
  profileId: string,
  userDataPath: string,
  sourceKey: string,
  record: ArtifactShareRecord,
  assertCurrent: () => void
): Promise<void> {
  return changeRecords(profileId, userDataPath, assertCurrent, { durable: true }, (records) => {
    records.shares[sourceKey] = { ...record, savedAt: Date.now() }
    records.shares = pruneRecords(records.shares, Date.now()).shares
    return true
  })
}

export function clearArtifactShareRecords(profileId: string, userDataPath: string): void {
  // A recycled inode must not let an in-flight fence keep the lifecycle this clear ends.
  lifecycleByPath.delete(recordPath(profileId, userDataPath))
  let lifecycleGeneration = 0
  try {
    lifecycleGeneration = readRecords(profileId, userDataPath, undefined, false).lifecycleGeneration
  } catch {
    // Clearing must recover sign-out from an unreadable token index.
  }
  writeDurableSecureJsonFile(recordPath(profileId, userDataPath), {
    version: 2,
    lifecycleGeneration: lifecycleGeneration + 1,
    lifecycleNonce: randomUUID(),
    shares: {}
  })
}

const lifecycleByPath = new Map<string, { stamp: string; lifecycle: string }>()

/** Every write replaces the file (new inode), so its stat stamp names one lifecycle: account checks
 *  read the whole index only when the file changed. */
export function captureArtifactShareLifecycle(profileId: string, userDataPath: string): string {
  const path = recordPath(profileId, userDataPath)
  let stamp = 'missing'
  try {
    const stat = statSync(path, { bigint: true })
    stamp = `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`
  } catch {
    // A missing or unreadable file goes through the full read, which reports it as before.
  }
  const cached = lifecycleByPath.get(path)
  if (cached?.stamp === stamp) {
    return cached.lifecycle
  }
  const records = readRecords(profileId, userDataPath, undefined, false)
  const lifecycle = `${records.lifecycleGeneration}:${records.lifecycleNonce}`
  lifecycleByPath.set(path, { stamp, lifecycle })
  return lifecycle
}

export function isArtifactShareLifecycleCurrent(
  profileId: string,
  userDataPath: string,
  lifecycle: string
): boolean {
  return captureArtifactShareLifecycle(profileId, userDataPath) === lifecycle
}
