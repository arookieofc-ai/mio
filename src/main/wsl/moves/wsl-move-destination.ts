import { z } from 'zod'
import { isRepoOnCatalogHost } from '../../../shared/execution-host/execution-host'
import { isMiodMigrationLocalWslSource } from '../../../shared/miod-migration/miod-migration-source-kind'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  MiodMigrationBlobDescriptorSchema,
  MIOD_MIGRATION_BLOB_KINDS,
  MAX_MIOD_MIGRATION_BLOBS
} from '../../../shared/miod-migration/miod-migration-blob-transfer'
import {
  MAX_MIOD_MIGRATION_SCROLLBACK_SNAPSHOTS,
  MiodMigrationDigestSchema,
  MiodMigrationIdentitySchema
} from '../../../shared/miod-migration/miod-migration-scrollback'
import { normalizeMiodMigrationImportReceipts } from '../../../shared/miod-migration/miod-migration-manifest-validation'
import type {
  MiodMigrationCatalogReference,
  MiodMigrationCatalogState
} from '../../../shared/miod-migration/miod-migration-manifest'
import type { WslMoveHost } from '../../persistence/moving-wsl-projects/execution/wsl-move-driver-ports'

export type HostRequest = (method: string, params: unknown) => Promise<unknown>

const reference = lazyZodSchema(() =>
  z.object({
    migrationId: MiodMigrationIdentitySchema,
    manifestSha256: MiodMigrationDigestSchema
  })
)
const stateReply = lazyZodSchema(() =>
  z.discriminatedUnion('state', [
    reference.extend({ state: z.literal('absent') }),
    reference.extend({
      state: z.literal('staged'),
      stagedAt: z.string().min(1),
      snapshotUploads: z
        .array(
          z.object({
            tabId: MiodMigrationIdentitySchema,
            leafId: MiodMigrationIdentitySchema,
            ref: MiodMigrationIdentitySchema,
            sha256: MiodMigrationDigestSchema,
            byteLength: z.int().nonnegative(),
            receivedBytes: z.int().nonnegative()
          })
        )
        .max(MAX_MIOD_MIGRATION_SCROLLBACK_SNAPSHOTS)
        .optional(),
      blobUploads: z
        .array(
          MiodMigrationBlobDescriptorSchema.safeExtend({
            receivedBytes: z.int().nonnegative()
          })
        )
        .max(MAX_MIOD_MIGRATION_BLOBS)
        .optional()
    }),
    reference.extend({ state: z.literal('committed'), receipt: z.unknown() })
  ])
)
const abortReply = lazyZodSchema(() =>
  z.object({
    aborted: z.boolean(),
    durableAbsent: z.literal(true).optional()
  })
)
const referenceAbortReply = lazyZodSchema(() =>
  reference.extend({
    ...abortReply.shape,
    state: z.enum(['absent', 'committed']),
    durableCommitted: z.literal(true).optional()
  })
)
const snapshotReply = lazyZodSchema(() =>
  reference.extend({
    ref: MiodMigrationIdentitySchema,
    acknowledgedOffset: z.int().nonnegative()
  })
)
const blobReply = lazyZodSchema(() =>
  reference.extend({
    blobKind: z.enum(MIOD_MIGRATION_BLOB_KINDS),
    key: z.string(),
    receivedBytes: z.int().nonnegative()
  })
)
const statusReply = lazyZodSchema(() => z.object({ capabilities: z.array(z.string()).optional() }))
const projects = lazyZodSchema(() => z.array(z.object({ id: z.string().min(1) })))
const repoList = lazyZodSchema(() =>
  z.object({
    repos: z.array(
      z.object({
        id: z.string().min(1),
        path: z.string().min(1),
        connectionId: z.string().nullish(),
        executionHostId: z.string().nullish()
      })
    )
  })
)

function verifyIdentity<T extends MiodMigrationCatalogReference>(
  expected: MiodMigrationCatalogReference,
  actual: T
): T {
  if (
    actual.migrationId !== expected.migrationId ||
    actual.manifestSha256 !== expected.manifestSha256
  ) {
    throw new Error('wsl_move_destination_reply_mismatch')
  }
  return actual
}

export function parseWslMoveCatalogState(
  expected: MiodMigrationCatalogReference,
  value: unknown
): MiodMigrationCatalogState {
  const result = verifyIdentity(expected, stateReply.parse(value))
  if (result.state !== 'committed') {
    return result
  }
  const [receipt] = normalizeMiodMigrationImportReceipts([result.receipt])
  if (!receipt || !isMiodMigrationLocalWslSource(receipt.source)) {
    throw new Error('wsl_move_destination_receipt_invalid')
  }
  return { ...result, receipt: verifyIdentity(expected, receipt) }
}

export function wslMoveDestination(
  request: HostRequest
): Pick<WslMoveHost, 'catalog' | 'commitWithBlobs' | 'blobs' | 'readHolding'> {
  const catalog: WslMoveHost['catalog'] = {
    readCapabilities: async () =>
      statusReply.parse(await request('status.get', {})).capabilities ?? [],
    readState: async (manifest) =>
      parseWslMoveCatalogState(
        manifest,
        await request('miod.migration.catalogState', { manifest })
      ),
    stage: async (manifest) =>
      parseWslMoveCatalogState(
        manifest,
        await request('miod.migration.stageCatalog', { manifest })
      ),
    commit: async (manifest) =>
      parseWslMoveCatalogState(
        manifest,
        await request('miod.migration.commitCatalog', { manifest })
      ),
    abort: async (manifest) => {
      const result = await request('miod.migration.abortCatalog', { manifest })
      return { ...parseWslMoveCatalogState(manifest, result), ...abortReply.parse(result) }
    },
    abortByReference: async (ref) =>
      verifyIdentity(
        ref,
        referenceAbortReply.parse(
          await request('miod.migration.abortCatalogByReference', {
            migrationId: ref.migrationId,
            manifestSha256: ref.manifestSha256
          })
        )
      ),
    stageChunk: async (chunk) => {
      const result = verifyIdentity(
        chunk,
        snapshotReply.parse(await request('miod.migration.stageSnapshotChunk', chunk))
      )
      if (result.ref !== chunk.ref) {
        throw new Error('wsl_move_snapshot_reply_mismatch')
      }
      return result
    },
    stageBlobChunk: async (chunk) => {
      const result = verifyIdentity(
        chunk,
        blobReply.parse(await request('miod.migration.stageBlobChunk', chunk))
      )
      if (result.blobKind !== chunk.blob.blobKind || result.key !== chunk.blob.key) {
        throw new Error('wsl_move_blob_reply_mismatch')
      }
      return result
    }
  }
  return {
    catalog,
    blobs: { stageChunk: catalog.stageBlobChunk },
    commitWithBlobs: async (manifest, expectedBlobs) =>
      parseWslMoveCatalogState(
        manifest,
        await request('miod.migration.commitCatalog', { manifest, expectedBlobs })
      ),
    readHolding: async () => {
      const [repositories, folders] = await Promise.all([
        request('repo.list', {}),
        request('folderWorkspace.list', {})
      ])
      const { repos } = repoList.parse(repositories)
      return {
        repos: repos.filter(isRepoOnCatalogHost),
        repoIds: repos.map((row) => row.id),
        folderWorkspaceIds: z
          .object({ folderWorkspaces: projects })
          .parse(folders)
          .folderWorkspaces.map((row) => row.id),
        highestGeneration: 0
      }
    }
  }
}
