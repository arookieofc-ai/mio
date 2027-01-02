import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { SkillInstallFailure } from './skill-install-failure'

export const SkillPackageIdentitySchema = lazyZodSchema(() =>
  z
    .object({
      packageId: z.string().min(1).max(128),
      versionId: z.string().min(1).max(128),
      packageDigest: z.string().regex(/^[a-f0-9]{64}$/),
      archiveSha256: z.string().regex(/^[a-f0-9]{64}$/),
      compressedBytes: z
        .number()
        .int()
        .positive()
        .max(40 * 1024 * 1024)
    })
    .strict()
)

const SkillInstallIngressSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('download-grant'),
        url: z.url(),
        expiresAt: z.iso.datetime({ offset: true })
      })
      .strict(),
    z.object({ kind: z.literal('staged-upload'), uploadId: z.string().min(1).max(128) }).strict(),
    z.object({ kind: z.literal('local-file'), path: z.string().min(1) }).strict()
  ])
)

const SkillNameSchema = lazyZodSchema(() => z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/))

export const SkillInstallDestinationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('scope', [
    z
      .object({
        scope: z.literal('global'),
        environmentId: z.string().min(1).optional(),
        executionTarget: z
          .discriminatedUnion('kind', [
            z.object({ kind: z.literal('host') }).strict(),
            z.object({ kind: z.literal('wsl'), distro: z.string().min(1) }).strict(),
            z.object({ kind: z.literal('ssh'), connectionId: z.string().min(1).max(128) }).strict()
          ])
          .optional()
      })
      .strict(),
    z
      .object({
        scope: z.literal('workspace'),
        worktreeId: z.string().min(1).optional(),
        folderWorkspaceId: z.string().min(1).optional()
      })
      .strict()
      .refine((value) => Boolean(value.worktreeId) !== Boolean(value.folderWorkspaceId))
  ])
)

/** Agents the user picked. Absent means every detected agent. */
const SkillInstallProvidersSchema = lazyZodSchema(() => z.array(z.string().min(1).max(64)).max(64))

export const SkillInstallRequestSchema = lazyStrictZodObject(() => ({
  operationId: z.string().min(1).max(128),
  package: SkillPackageIdentitySchema,
  ingress: SkillInstallIngressSchema,
  destination: SkillInstallDestinationSchema,
  providers: SkillInstallProvidersSchema.optional(),
  conflictResolution: z
    .enum(['replace-unmodified', 'replace-and-discard-local', 'cancel'])
    .optional()
}))

export const SkillInstallPreviewRequestSchema = lazyStrictZodObject(() => ({
  package: SkillPackageIdentitySchema,
  name: SkillNameSchema,
  destination: SkillInstallDestinationSchema
}))

export const SkillRemoveRequestSchema = lazyStrictZodObject(() => ({
  operationId: z.string().min(1).max(128),
  name: SkillNameSchema,
  destination: SkillInstallDestinationSchema,
  conflictResolution: z.enum(['replace-and-discard-local', 'cancel']).optional()
}))

export type SkillInstallRequest = z.infer<typeof SkillInstallRequestSchema>
export type SkillInstallDestination = z.infer<typeof SkillInstallDestinationSchema>
export type SkillPackageIdentity = z.infer<typeof SkillPackageIdentitySchema>
export type SkillInstallPreviewRequest = z.infer<typeof SkillInstallPreviewRequestSchema>
export type SkillRemoveRequest = z.infer<typeof SkillRemoveRequestSchema>

export type SkillInstallPreview = {
  name: string
  packageDigest: string
  destinationIdentity: string
  currentState:
    | 'missing'
    | 'unchanged'
    | 'clean-update'
    | 'modified'
    | 'unowned'
    | 'external-link'
    | 'name-collision'
  providers: {
    provider: string
    topology: 'canonical-copy' | 'provider-alias' | 'independent-copy'
    state: 'ready' | 'missing' | 'conflict'
  }[]
}

export type ManagedSkillInstall = {
  name: string
  packageId: string
  versionId: string
  packageDigest: string
  bundleDigest?: string
  scope: 'global' | 'workspace'
  destinationIdentity: string
  destination: SkillInstallDestination
  providers?: string[]
  installedAt: string
  state: 'unchanged' | 'modified' | 'missing'
}

export type SkillPlacementResult = {
  provider: string
  path: string
  topology: 'canonical-copy' | 'provider-alias' | 'independent-copy'
  status: 'installed' | 'unchanged' | 'removed' | 'skipped' | 'failed'
  errmiotegory?: string
  failure?: SkillInstallFailure
}

export type SkillInstallResult = {
  operationId: string
  status:
    | 'installed'
    | 'updated'
    | 'unchanged'
    | 'removed'
    | 'conflict'
    | 'partial'
    | 'cancelled'
    | 'failed'
  name: string
  packageDigest: string
  canonicalPath?: string
  placements: SkillPlacementResult[]
  conflict?: {
    kind: 'modified' | 'unowned' | 'external-link' | 'name-collision'
    existingDigest?: string
  }
  errmiotegory?: string
  failure?: SkillInstallFailure
}
