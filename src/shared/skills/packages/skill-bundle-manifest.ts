import { createHash } from 'node:crypto'
import { z } from 'zod'
import { lazyStrictZodObject } from '../../schema/lazy-zod-schema'
import {
  SKILL_ID_PATTERN,
  SKILL_PACKAGE_MAX_TOTAL_BYTES,
  SKILL_SHA256_PATTERN,
  SkillPackageFileSchema,
  computeSkillPackageDigest,
  validateSkillPackageFiles,
  validateSkillPackageName
} from './skill-package-manifest'

export const SKILL_BUNDLE_SCHEMA_VERSION = 1 as const
export const AGENT_PLUGIN_SCHEMA_V1 =
  'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json' as const
export const MIO_SKILL_BUNDLE_MANIFEST_PATH = 'com.arookieofc.mio.skill-sharing/manifest.json'
export const AGENT_PLUGIN_MANIFEST_PATH = 'plugin.json'

const PLUGIN_NAME_PATTERN = /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/

const AgentPluginAuthorSchema = lazyStrictZodObject(() => ({
  name: z.string().optional(),
  email: z.string().optional(),
  url: z.string().optional()
}))

export const AgentPluginManifestV1Schema = lazyStrictZodObject(() => ({
  $schema: z.literal(AGENT_PLUGIN_SCHEMA_V1),
  name: z.string().min(1).max(64).regex(PLUGIN_NAME_PATTERN),
  version: z.string().optional(),
  description: z.string().optional(),
  author: AgentPluginAuthorSchema.optional(),
  homepage: z.string().optional(),
  repository: z.string().optional(),
  license: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  extensions: z.record(z.string(), z.record(z.string(), z.unknown())).optional()
}))

export type AgentPluginManifestV1 = z.infer<typeof AgentPluginManifestV1Schema>

export const SkillBundleEntrySchema = lazyStrictZodObject(() => ({
  id: z.string().regex(SKILL_ID_PATTERN),
  name: z.string(),
  description: z.string().max(4096),
  digest: z.string().regex(SKILL_SHA256_PATTERN),
  files: z.array(SkillPackageFileSchema).min(1).max(512)
}))

export type SkillBundleEntry = z.infer<typeof SkillBundleEntrySchema>

export const SkillBundleManifestV1Schema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(SKILL_BUNDLE_SCHEMA_VERSION),
  packageId: z.string().regex(SKILL_ID_PATTERN),
  versionId: z.string().regex(SKILL_ID_PATTERN),
  bundleName: z.string().min(1).max(64).regex(PLUGIN_NAME_PATTERN),
  description: z.string().max(4096),
  createdAt: z.iso.datetime({ offset: true }),
  skills: z.array(SkillBundleEntrySchema).min(1).max(512),
  bundleDigest: z.string().regex(SKILL_SHA256_PATTERN)
}))

export type SkillBundleManifestV1 = z.infer<typeof SkillBundleManifestV1Schema>

export function computeSkillBundleDigest(skills: readonly SkillBundleEntry[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify(
        skills.map((skill) => ({ id: skill.id, name: skill.name, digest: skill.digest }))
      )
    )
    .digest('hex')
}

export function parseAgentPluginManifest(value: unknown): AgentPluginManifestV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('skill-bundle-plugin-manifest-invalid')
  }
  const candidate = value as Record<string, unknown>
  const extensions =
    candidate.extensions &&
    typeof candidate.extensions === 'object' &&
    !Array.isArray(candidate.extensions)
      ? candidate.extensions
      : undefined
  const parsed = AgentPluginManifestV1Schema.safeParse({
    $schema: candidate.$schema,
    name: candidate.name,
    version: candidate.version,
    description: candidate.description,
    author: candidate.author,
    homepage: candidate.homepage,
    repository: candidate.repository,
    license: candidate.license,
    keywords: candidate.keywords,
    extensions
  })
  if (!parsed.success) {
    throw new Error('skill-bundle-plugin-manifest-invalid')
  }
  return parsed.data
}

export function parseSkillBundleManifest(value: unknown): SkillBundleManifestV1 {
  const parsed = SkillBundleManifestV1Schema.safeParse(value)
  if (!parsed.success) {
    throw new Error('skill-bundle-manifest-invalid')
  }
  const foldedNames = new Set<string>()
  const ids = new Set<string>()
  let totalFiles = 0
  let totalBytes = 0
  let previousName: string | null = null
  for (const skill of parsed.data.skills) {
    validateSkillPackageName(skill.name)
    if (previousName !== null && skill.name <= previousName) {
      throw new Error('skill-bundle-skill-order')
    }
    previousName = skill.name
    const foldedName = skill.name.toLocaleLowerCase('en-US')
    if (foldedNames.has(foldedName) || ids.has(skill.id)) {
      throw new Error('skill-bundle-skill-collision')
    }
    foldedNames.add(foldedName)
    ids.add(skill.id)
    totalBytes += validateSkillPackageFiles(skill.files, {
      pathOrder: 'skill-bundle-manifest-path-order',
      caseCollision: 'skill-bundle-case-collision'
    })
    if (computeSkillPackageDigest(skill.files) !== skill.digest) {
      throw new Error('skill-bundle-skill-digest-mismatch')
    }
    totalFiles += skill.files.length
    if (totalFiles > 512 || totalBytes > SKILL_PACKAGE_MAX_TOTAL_BYTES) {
      throw new Error('skill-bundle-content-limit')
    }
  }
  if (computeSkillBundleDigest(parsed.data.skills) !== parsed.data.bundleDigest) {
    throw new Error('skill-bundle-digest-mismatch')
  }
  return parsed.data
}
