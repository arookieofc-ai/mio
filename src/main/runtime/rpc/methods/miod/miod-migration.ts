import type { z } from 'zod'
import {
  MiodMigrationCatalogParams,
  MiodMigrationCatalogReferenceParams,
  MiodMigrationCommitCatalogParams
} from '../../../../../shared/rpc-contract/host-management/miod-migration-params'
import { parseMiodMigrationManifest } from '../../../../../shared/miod-migration/miod-migration-manifest-validation'
import { MiodMigrationSnapshotChunkRequestSchema } from '../../../../../shared/miod-migration/miod-migration-scrollback'
import { MiodMigrationBlobChunkRequestSchema } from '../../../../../shared/miod-migration/miod-migration-blob-transfer'
import { assertMiodMigrationManifestDigest } from '../../../../miod/migration/miod-migration-manifest-digest'
import { assertMiodMigrationSourceServedHere } from '../../../../miod/migration/miod-migration-wsl-destination'
import { hostAdminMethod } from '../method-by-permission'
import type { RpcContext } from '../../core'

export const MIOD_MIGRATION_METHODS = [
  hostAdminMethod(
    'miod.migration.stageCatalog',
    MiodMigrationCatalogParams,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageMiodMigrationCatalog(migrationManifest(params), {
        signal: context.signal
      })
    }
  ),
  hostAdminMethod(
    'miod.migration.commitCatalog',
    MiodMigrationCommitCatalogParams,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.commitStagedMiodMigrationCatalog(migrationManifest(params), {
        signal: context.signal,
        ...(params.expectedBlobs ? { expectedBlobs: params.expectedBlobs } : {})
      })
    }
  ),
  hostAdminMethod(
    'miod.migration.stageSnapshotChunk',
    MiodMigrationSnapshotChunkRequestSchema,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageMiodMigrationSnapshotChunk(params)
    }
  ),
  // A separate method, not a field on stageSnapshotChunk: an older host would strip the field and
  // stage the bytes as a snapshot.
  hostAdminMethod(
    'miod.migration.stageBlobChunk',
    MiodMigrationBlobChunkRequestSchema,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageMiodMigrationBlobChunk(params)
    }
  ),
  hostAdminMethod(
    'miod.migration.abortCatalog',
    MiodMigrationCatalogParams,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.abortStagedMiodMigrationCatalog(migrationManifest(params), {
        signal: context.signal
      })
    }
  ),
  // Why a reference: a source fenced on a manifest no request can carry must still be releasable.
  hostAdminMethod(
    'miod.migration.abortCatalogByReference',
    MiodMigrationCatalogReferenceParams,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.abortStagedMiodMigrationCatalogByReference(params, {
        signal: context.signal
      })
    }
  ),
  hostAdminMethod(
    'miod.migration.catalogState',
    MiodMigrationCatalogParams,
    async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.getMiodMigrationCatalogState(migrationManifest(params))
    }
  )
]

function migrationManifest(params: z.infer<typeof MiodMigrationCatalogParams>) {
  const manifest = parseMiodMigrationManifest(params.manifest)
  // Raw, not parsed: parsing drops fields this host predates, which a newer client signed.
  assertMiodMigrationManifestDigest(params.manifest)
  assertMiodMigrationSourceServedHere(manifest.source)
  return manifest
}

function requireMigrationRuntimeClient(context: RpcContext): void {
  if (context.clientKind !== 'runtime' || !context.pairedDeviceId) {
    throw new Error('miod_migration_runtime_client_required')
  }
}
