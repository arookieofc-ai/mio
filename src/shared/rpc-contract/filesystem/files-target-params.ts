import { z } from 'zod'
import { lazyZodExtender } from '../../schema/lazy-zod-schema'
import { requiredString, worktreeSelectorParams } from '../rpc-param-primitives'

export const WorktreeSelector = worktreeSelectorParams()

const extendWorktreeSelector = lazyZodExtender(() => WorktreeSelector)

// Why: optional so older hosts ignore it and older clients keep the legacy trailing batch window;
// unknown future values fall back to legacy instead of rejecting the subscription.
export const FileWatch = extendWorktreeSelector(() => ({
  batchCadence: z.enum(['interval']).optional().catch(undefined)
}))

export type FileWatchBatchCadence = NonNullable<z.infer<typeof FileWatch>['batchCadence']>

export const FileOpen = extendWorktreeSelector(() => ({
  relativePath: requiredString('Missing relative path')
}))
