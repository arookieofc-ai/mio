import { z } from 'zod'
import { lazyZodObject } from '../../../../shared/schema/lazy-zod-schema'
import { pluginWorkspaceId } from '../../../../shared/plugins/workers/plugin-host-api-workspace-methods'

export const worktreeRecord = lazyZodObject(() => ({
  id: z.string(),
  identity: z.object({ key: z.string() }).optional()
}))

export const worktreeIdentityAnswer = lazyZodObject(() => ({ worktree: worktreeRecord }))

export const listedWorktreeId = (worktree: z.output<typeof worktreeRecord>): string =>
  pluginWorkspaceId({ id: worktree.id, identityKey: worktree.identity?.key })
