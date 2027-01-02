import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject } from '../../schema/lazy-zod-schema'
import { SkillPackageIdentitySchema } from '../installation/skill-install-contract'
import { SkillBundlePackageIdentitySchema } from '../installation/skill-bundle-install-contract'

export const SKILL_UPLOAD_CHUNK_MAX_BYTES = 256 * 1024

export const SkillUploadBeginRequestSchema = lazyStrictZodObject(() => ({
  package: z.union([SkillPackageIdentitySchema, SkillBundlePackageIdentitySchema]),
  transferId: z.string().min(1).max(128).optional()
}))

export const SkillUploadBeginResultSchema = lazyZodObject(() => ({
  uploadId: z.string().min(1).max(128),
  chunkBytes: z.number().int().positive(),
  acknowledgedOffset: z.number().int().nonnegative().optional().default(0)
}))

export const SkillUploadChunkRequestSchema = lazyStrictZodObject(() => ({
  uploadId: z.string().min(1).max(128),
  offset: z.number().int().nonnegative(),
  bytesBase64: z.string().max(Math.ceil(SKILL_UPLOAD_CHUNK_MAX_BYTES / 3) * 4 + 8)
}))

export const SkillUploadCommitRequestSchema = lazyStrictZodObject(() => ({
  uploadId: z.string().min(1).max(128)
}))

export type SkillUploadBeginRequest = z.infer<typeof SkillUploadBeginRequestSchema>
export type SkillUploadBeginResult = z.infer<typeof SkillUploadBeginResultSchema>
export type SkillUploadChunkRequest = z.infer<typeof SkillUploadChunkRequestSchema>
