// Zod schemas for the bot-cloud API responses: versions, shares, and shared versions.
import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export const Id = lazyZodSchema(() => z.string().regex(ID_PATTERN))

export const BotCloudVersionSchema = lazyZodObject(() => ({
  packageId: Id,
  versionId: Id,
  /** The package name, `bot-<id>`. */
  name: z.string(),
  description: z.string(),
  /** The transport manifest's botDigest. */
  packageDigest: z.string(),
  archiveSha256: z.string(),
  compressedBytes: z.number(),
  createdAt: z.string(),
  /** The transport manifest; `displayName` is the bot's own name. */
  manifest: z.looseObject({ displayName: z.string() })
}))

export type BotCloudVersion = z.infer<typeof BotCloudVersionSchema>

/** A version as a link serves it: who published it (null when the account has no display name) and when. */
export const BotSharedVersionSchema = lazyZodSchema(() =>
  BotCloudVersionSchema.extend({
    publisher: z.object({ displayName: z.string().nullable() }),
    publishedAt: z.string()
  })
)

export type BotSharedVersion = z.infer<typeof BotSharedVersionSchema>

export const BotCloudShareSchema = lazyZodObject(() => ({
  id: Id,
  url: z.string(),
  pinnedVersionId: Id
}))

export type BotCloudShare = z.infer<typeof BotCloudShareSchema>

export const BotCloudOwnedShareSchema = lazyZodSchema(() =>
  BotCloudShareSchema.extend({
    packageId: Id,
    name: z.string(),
    createdAt: z.string(),
    canonical: z.boolean(),
    pinnedVersionId: Id.optional()
  })
)

export type BotCloudOwnedShare = z.infer<typeof BotCloudOwnedShareSchema>
