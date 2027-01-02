import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { SkillDiscoveryTargetSchema } from '../discovery/skills'

/** Reason codes let clients localize remote results and group skips. */
export type SkillDeleteBlockReason = 'bundled' | 'plugin' | 'unowned' | 'missing' | 'stale'

export const SKILL_DELETE_PLACEMENT_KINDS = ['canonical', 'alias-dir', 'alias-file'] as const
export type SkillDeletePlacementKind = (typeof SKILL_DELETE_PLACEMENT_KINDS)[number]

export type SkillDeleteStatus = 'deleted' | 'skipped' | 'partial' | 'failed' | 'busy'

/** One UI page is the largest offered selection. */
export const MAX_SKILL_DELETE_BATCH = 512

const SkillPathSchema = lazyZodSchema(() => z.string().min(1).max(4096))

const SkillDeleteTargetSkillSchema = lazyStrictZodObject(() => ({
  /** Use DiscoveredSkill.id; paths may have changed since the scan. */
  id: z.string().min(1).max(128),
  directoryPath: SkillPathSchema,
  skillFilePath: SkillPathSchema,
  name: z.string().min(1).max(256),
  /** `stat(skillFilePath).mtimeMs` as displayed; null fails the guard closed. */
  updatedAt: z.number().nullable()
}))

/** Strict so old hosts reject unknown delete-affecting fields instead of silently ignoring them. */
export const SkillDeleteRequestSchema = lazyStrictZodObject(() => ({
  operationId: z.string().min(1).max(128),
  // Preserve the scan’s target exactly, including absence.
  target: SkillDiscoveryTargetSchema.optional(),
  skills: z.array(SkillDeleteTargetSkillSchema).min(1).max(MAX_SKILL_DELETE_BATCH)
}))

export type SkillDeleteRequest = z.infer<typeof SkillDeleteRequestSchema>
export type SkillDeleteTargetSkill = z.infer<typeof SkillDeleteTargetSkillSchema>

export type SkillDeletePlacement = {
  path: string
  kind: SkillDeletePlacementKind
  rootLabel: string
}

export type SkillDeletePlanEntry = {
  id: string
  name: string
  /** Realpath of skillFilePath, not the deletion lock key (see delete service). */
  canonicalPath: string
  placements: SkillDeletePlacement[]
  blocked?: SkillDeleteBlockReason
}

export type SkillDeletePlan = {
  operationId: string
  skills: SkillDeletePlanEntry[]
}

export type SkillDeleteResultEntry = {
  id: string
  name: string
  status: SkillDeleteStatus
  /** Present when status is 'skipped'; same vocabulary as the plan. */
  blocked?: SkillDeleteBlockReason
  removedPaths: string[]
  /** Present when status is 'partial'. */
  stagedPaths?: string[]
}
export type SkillDeleteResult = {
  operationId: string
  skills: SkillDeleteResultEntry[]
}
