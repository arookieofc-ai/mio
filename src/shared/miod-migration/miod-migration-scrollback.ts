import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../schema/lazy-zod-schema'
import { TERMINAL_SCROLLBACK_STORE_BYTE_LIMIT } from '../terminal/replay/terminal-scrollback-limits'
import type { WorkspaceSessionState } from '../workspace-session/workspace-session-state-types'
import {
  assertUnique,
  boundedArray,
  requiredRecord,
  requiredString
} from './miod-migration-dormant-value-validation'

export const MAX_MIOD_MIGRATION_SCROLLBACK_SNAPSHOTS = 512
export const MAX_MIOD_MIGRATION_SCROLLBACK_TOTAL_BYTES = 256 * 1024 * 1024
export const MIOD_MIGRATION_SCROLLBACK_CHUNK_BYTES = 128 * 1024

export const MiodMigrationIdentitySchema = lazyZodSchema(() => z.string().min(1).max(256))
export const MiodMigrationDigestSchema = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
const SnapshotRef = lazyZodSchema(() => z.string().regex(/^v1-[a-f0-9]{32}$/))
export const MiodMigrationChunkBase64Schema = lazyZodSchema(() =>
  z
    .string()
    .max(Math.ceil(MIOD_MIGRATION_SCROLLBACK_CHUNK_BYTES / 3) * 4)
    .refine((value) => {
      try {
        return value.length > 0 && Buffer.from(value, 'base64').toString('base64') === value
      } catch {
        return false
      }
    })
)

export type MiodMigrationTerminalScrollbackSnapshot = {
  tabId: string
  leafId: string
  ref: string
  sha256: string
  byteLength: number
}

// Not strict: an older host must ignore optional fields a newer client adds.
export const MiodMigrationSnapshotChunkRequestSchema = lazyZodObject(() => ({
  migrationId: MiodMigrationIdentitySchema,
  manifestSha256: MiodMigrationDigestSchema,
  ref: SnapshotRef,
  offset: z.number().int().nonnegative().max(MAX_MIOD_MIGRATION_SCROLLBACK_TOTAL_BYTES),
  bytesBase64: MiodMigrationChunkBase64Schema
}))

export type MiodMigrationSnapshotChunkRequest = z.infer<
  typeof MiodMigrationSnapshotChunkRequestSchema
>

export type MiodMigrationSnapshotChunkResult = {
  migrationId: string
  manifestSha256: string
  ref: string
  acknowledgedOffset: number
}

export type MiodMigrationSnapshotUploadState = MiodMigrationTerminalScrollbackSnapshot & {
  receivedBytes: number
}

export function parseMiodMigrationTerminalScrollbackSnapshots(
  value: unknown
): MiodMigrationTerminalScrollbackSnapshot[] {
  const snapshots = boundedArray(
    value,
    parseSnapshot,
    'scrollback_snapshots',
    MAX_MIOD_MIGRATION_SCROLLBACK_SNAPSHOTS
  )
  assertUnique(snapshots, (entry) => entry.ref, 'scrollback_snapshot_ref')
  assertUnique(snapshots, (entry) => `${entry.tabId}\0${entry.leafId}`, 'scrollback_snapshot_leaf')
  if (
    snapshots.reduce((total, entry) => total + entry.byteLength, 0) >
    MAX_MIOD_MIGRATION_SCROLLBACK_TOTAL_BYTES
  ) {
    throw new Error('miod_migration_dormant_scrollback_snapshots_too_large')
  }
  return snapshots
}

export function assertMiodMigrationScrollbackReferences(
  session: WorkspaceSessionState | undefined,
  snapshots: readonly MiodMigrationTerminalScrollbackSnapshot[]
): void {
  const expected = new Map(snapshots.map((entry) => [`${entry.tabId}\0${entry.leafId}`, entry]))
  let referenceCount = 0
  for (const [tabId, layout] of Object.entries(session?.terminalLayoutsByTabId ?? {})) {
    for (const [leafId, ref] of Object.entries(layout.scrollbackRefsByLeafId ?? {})) {
      const descriptor = expected.get(`${tabId}\0${leafId}`)
      if (!descriptor || descriptor.ref !== ref) {
        throw new Error('miod_migration_dormant_scrollback_reference_invalid')
      }
      referenceCount += 1
    }
  }
  if (referenceCount !== snapshots.length) {
    throw new Error('miod_migration_dormant_scrollback_reference_invalid')
  }
}

export function decodeMiodMigrationSnapshotChunk(bytesBase64: string): Buffer {
  return decodeMiodMigrationChunk(bytesBase64, 'miod_migration_snapshot_chunk_invalid')
}

/** One canonical, non-empty chunk of at most the shared transfer size; `error` names the channel. */
export function decodeMiodMigrationChunk(bytesBase64: string, error: string): Buffer {
  const bytes = Buffer.from(bytesBase64, 'base64')
  if (
    bytes.length === 0 ||
    bytes.length > MIOD_MIGRATION_SCROLLBACK_CHUNK_BYTES ||
    bytes.toString('base64') !== bytesBase64
  ) {
    throw new Error(error)
  }
  return bytes
}

function parseSnapshot(value: unknown): MiodMigrationTerminalScrollbackSnapshot {
  const record = requiredRecord(value, 'miod_migration_dormant_scrollback_snapshot_invalid')
  const ref = requiredString(record.ref, 'miod_migration_dormant_scrollback_ref_invalid')
  const sha256 = requiredString(record.sha256, 'miod_migration_dormant_scrollback_digest_invalid')
  if (!SnapshotRef.safeParse(ref).success || !MiodMigrationDigestSchema.safeParse(sha256).success) {
    throw new Error('miod_migration_dormant_scrollback_identity_invalid')
  }
  if (
    !Number.isSafeInteger(record.byteLength) ||
    Number(record.byteLength) < 1 ||
    Number(record.byteLength) > TERMINAL_SCROLLBACK_STORE_BYTE_LIMIT
  ) {
    throw new Error('miod_migration_dormant_scrollback_size_invalid')
  }
  return {
    tabId: requiredString(record.tabId, 'miod_migration_dormant_scrollback_tab_invalid'),
    leafId: requiredString(record.leafId, 'miod_migration_dormant_scrollback_leaf_invalid'),
    ref,
    sha256,
    byteLength: Number(record.byteLength)
  }
}
