import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const WORKSPACE_LIFECYCLE_KINDS = ['create', 'sleep', 'wake', 'close', 'delete'] as const

export type WorkspaceLifecycleKind = (typeof WORKSPACE_LIFECYCLE_KINDS)[number]

/** Accepted lifecycle command hint; transient across restarts. */
const WorkspaceLifecycleHintSchema = lazyZodObject(() => ({
  kind: z.enum(WORKSPACE_LIFECYCLE_KINDS),
  /** Commands accepted after this one and still waiting. */
  queuedBehind: z.number(),
  /** Last outcome unconfirmed by host; pause the queue pending proof. */
  paused: z.literal(true).optional()
}))

export type WorkspaceLifecycleHint = z.infer<typeof WorkspaceLifecycleHintSchema>
