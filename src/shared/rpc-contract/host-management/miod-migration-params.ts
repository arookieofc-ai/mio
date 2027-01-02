import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  MAX_MIOD_MIGRATION_BLOBS,
  MiodMigrationBlobDescriptorSchema
} from '../../miod-migration/miod-migration-blob-transfer'

// Let the handler parse/digest-check the manifest so malformed input receives a migration-specific refusal.
export const MiodMigrationCatalogParams = lazyZodObject(() => ({ manifest: z.unknown() }))

// Optional: sent only to a blob-channel destination, so SSH and older peers see `{ manifest }`.
export const MiodMigrationCommitCatalogParams = lazyZodSchema(() =>
  MiodMigrationCatalogParams.extend({
    expectedBlobs: z
      .array(MiodMigrationBlobDescriptorSchema)
      .max(MAX_MIOD_MIGRATION_BLOBS)
      .optional()
  })
)

// The manifest's identity alone, for a request the whole manifest would overflow.
export const MiodMigrationCatalogReferenceParams = lazyZodObject(() => ({
  migrationId: z.string().min(1).max(256),
  manifestSha256: z.string().regex(/^[a-f0-9]{64}$/)
}))
