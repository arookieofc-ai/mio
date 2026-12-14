import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mapWithConcurrencyUntilFailure } from '../../../shared/concurrency/map-with-concurrency'
import {
  MIOD_VERSION,
  MIOD_VERSION_FILENAME
} from '../../../shared/remote-runtime/miod-distribution/miod-artifacts'
import {
  fileSignature,
  writeMiodArtifactVerificationRecord,
  type MiodArtifactVerificationRecord
} from './miod-artifact-verification-record'
import { verifyFileSha256 } from '../../node-runtime/pinned-runtime-materializer'
import { readMiodArtifactDigest } from './miod-artifact-identity'

export type ArtifactSource = { filename: string; path: string; executable?: boolean }
export type ExpectedSha256 = { sha256: string; label: string }
type SignedSource = MiodArtifactVerificationRecord['sources'][number]
type RecordedSlot = NonNullable<MiodArtifactVerificationRecord['slot']>
type ArtifactIdentity = {
  fullVersion: string
  contentDigest: string
  sourceHashes: Map<string, string>
  /** Null when any source changed too recently to trust its signature. */
  signed: SignedSource[] | null
}

/** Read each source once for manifest/identity hashes; reuse only unchanged recorded signatures. */
export async function verifiedArtifactIdentity(
  sources: ArtifactSource[],
  expected: Map<string, ExpectedSha256>,
  record: MiodArtifactVerificationRecord | null,
  nowMs: number,
  /** Avoid stat calls when records are disabled. */
  sign = true
): Promise<ArtifactIdentity> {
  const signatures = sign
    ? await Promise.all(sources.map((source) => fileSignature(source.path, nowMs)))
    : sources.map(() => null)
  const reusable =
    record !== null &&
    record.sources.length === sources.length &&
    sources.every((source, index) => {
      const entry = record.sources[index]
      const signature = signatures[index]
      return (
        entry?.filename === source.filename &&
        entry.path === source.path &&
        signature?.settled === true &&
        entry.signature === signature.signature &&
        entry.sha256 === expected.get(source.filename)?.sha256
      )
    })
  if (record && reusable) {
    return {
      fullVersion: `${MIOD_VERSION}+${record.contentDigest}`,
      contentDigest: record.contentDigest,
      sourceHashes: new Map(record.sources.map((entry) => [entry.filename, entry.sha256])),
      signed: record.sources
    }
  }
  const sourceHashes = new Map<string, string>()
  const signed: SignedSource[] = []
  const contentDigest = await readMiodArtifactDigest(
    sources.map((source) => source.path),
    (index, actual) => {
      const source = sources[index]
      const want = expected.get(source.filename)
      if (!want) {
        throw new Error(`Packaged miod template manifest omits ${source.filename}`)
      }
      if (actual !== want.sha256) {
        throw new Error(
          `${want.label} checksum mismatch: expected ${want.sha256}, got ${actual ?? 'missing'}`
        )
      }
      sourceHashes.set(source.filename, actual)
      const signature = signatures[index]
      if (signature?.settled) {
        signed.push({
          filename: source.filename,
          path: source.path,
          signature: signature.signature,
          sha256: actual
        })
      }
    }
  )
  return {
    fullVersion: `${MIOD_VERSION}+${contentDigest}`,
    contentDigest,
    sourceHashes,
    signed: signed.length === sources.length ? signed : null
  }
}

export function sameHashes(
  record: MiodArtifactVerificationRecord,
  sourceHashes: Map<string, string>
): boolean {
  return (
    record.sources.length === sourceHashes.size &&
    record.sources.every((entry) => sourceHashes.get(entry.filename) === entry.sha256)
  )
}

export async function slotMatchesRecord(
  dir: string,
  fullVersion: string,
  sources: ArtifactSource[],
  recorded: RecordedSlot | null,
  nowMs: number
): Promise<boolean> {
  if (recorded?.path !== dir || recorded.files.length !== sources.length) {
    return false
  }
  try {
    if ((await readFile(join(dir, MIOD_VERSION_FILENAME), 'utf8')).trim() !== fullVersion) {
      return false
    }
  } catch {
    return false
  }
  const signatures = await Promise.all(
    sources.map((source) => fileSignature(join(dir, source.filename), nowMs))
  )
  return sources.every((source, index) => {
    const entry = recorded.files[index]
    const signature = signatures[index]
    return (
      entry?.filename === source.filename &&
      signature?.settled === true &&
      entry.signature === signature.signature
    )
  })
}

export async function signSlot(
  dir: string,
  sources: ArtifactSource[],
  nowMs: number
): Promise<RecordedSlot | null> {
  const signatures = await Promise.all(
    sources.map((source) => fileSignature(join(dir, source.filename), nowMs))
  )
  const files: RecordedSlot['files'] = []
  for (const [index, source] of sources.entries()) {
    const signature = signatures[index]
    if (!signature?.settled) {
      return null
    }
    files.push({ filename: source.filename, signature: signature.signature })
  }
  return { path: dir, files }
}

export async function rememberVerification(
  targetRoot: string,
  previous: MiodArtifactVerificationRecord | null,
  identity: ArtifactIdentity,
  slot: RecordedSlot | null
): Promise<void> {
  if (!identity.signed) {
    return
  }
  const next: MiodArtifactVerificationRecord = {
    version: 1,
    contentDigest: identity.contentDigest,
    sources: identity.signed,
    slot
  }
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) {
    return
  }
  await writeMiodArtifactVerificationRecord(targetRoot, next)
}

export async function isCompleteArtifact(
  dir: string,
  fullVersion: string,
  sources: { filename: string }[],
  sourceHashes: Map<string, string>
): Promise<boolean> {
  try {
    if ((await readFile(join(dir, MIOD_VERSION_FILENAME), 'utf8')).trim() !== fullVersion) {
      return false
    }
    await mapWithConcurrencyUntilFailure(sources, 8, async ({ filename }) => {
      const expected = sourceHashes.get(filename)
      if (!expected) {
        throw new Error(`Missing miod artifact checksum for ${filename}`)
      }
      await verifyFileSha256(join(dir, filename), expected, filename)
    })
    return true
  } catch {
    return false
  }
}
