import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WslMoveRequestSchema } from '../../wsl-move/wsl-move-request'

const id = lazyZodSchema(() => z.string().min(1).max(1_024))
const ids = lazyZodSchema(() => z.array(id).max(10_000))

export const WslDesktopPathParams = lazyStrictZodObject(() => ({
  path: z
    .string()
    .min(1)
    .max(32_767)
    .refine((path) => !path.includes('\0'))
}))

export const WslHostAddParams = lazyStrictZodObject(() => ({
  distro: WslMoveRequestSchema.shape.distro,
  startIfStopped: z.boolean().optional()
}))
export const WslHostIdParams = lazyStrictZodObject(() => ({ environmentId: id }))
export const WslHostConnectParams = lazyZodSchema(() =>
  WslHostIdParams.extend({
    intent: z.enum(['update', 'force', 'restart-as-wsl-host']).optional(),
    withdrawPendingRemoval: z.boolean().optional()
  })
)
export const WslHostFocusParams = lazyStrictZodObject(() => ({ environmentId: id.nullable() }))
export const WslHostVisibleWorkParams = lazyStrictZodObject(() => ({ environmentIds: ids }))
export const WslDistroParams = lazyStrictZodObject(() => ({
  distro: WslMoveRequestSchema.shape.distro
}))
export const WslMoveParams = lazyZodSchema(() => WslMoveRequestSchema.strict())
export const WslMoveLedgerParams = lazyStrictZodObject(() => ({ migrationId: id, storeId: id }))
export const WslMoveUseLocallyParams = lazyStrictZodObject(() => ({
  kind: z.enum(['repo', 'folder']),
  id,
  unsavedWorkspaceIds: ids.optional()
}))
export const WslMoveActionParams = lazyZodSchema(() =>
  WslDistroParams.extend({
    action: z.enum(['retry', 'not-now', 'restore']),
    unsavedWorkspaceIds: ids.optional()
  })
)
export const WslMoveSleptPanesParams = lazyStrictZodObject(() => ({
  requestId: id,
  sleptPanes: WslMoveRequestSchema.shape.sleptPanes.unwrap()
}))
