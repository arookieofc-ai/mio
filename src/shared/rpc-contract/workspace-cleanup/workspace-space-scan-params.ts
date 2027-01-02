import * as z from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const WorkspaceSpaceScanParams = lazyZodObject(() => {
  const repoSchema = z.object({
    id: z.string().min(1).max(1024),
    path: z.string().min(1).max(4096),
    displayName: z.string().max(1024),
    connectionId: z.string().max(1024).nullable().optional(),
    executionHostId: z.string().max(1024).nullable().optional()
  })
  const worktreeSchema = z.object({
    id: z.string().min(1).max(1024),
    repoId: z.string().min(1).max(1024),
    displayName: z.string().max(1024),
    path: z.string().min(1).max(4096),
    branch: z.string().max(1024),
    isMainWorktree: z.boolean(),
    isSparse: z.boolean().optional(),
    lastActivityAt: z.number(),
    hostId: z.string().max(1024).nullable().optional()
  })
  return {
    repos: z.array(repoSchema).max(2_000).optional(),
    worktrees: z.array(worktreeSchema).max(20_000).optional()
  }
})
