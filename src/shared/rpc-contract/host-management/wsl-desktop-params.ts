import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WslMoveRequestSchema } from '../../wsl-move/wsl-move-request'

const id = lazyZodSchema(() => z.string().min(1).max(1_024))
const ids = lazyZodSchema(() => z.array(id).max(10_000))

export const WslDesktopPathParams = lazyZodSchema(() =>
  z.strictObject({
    path: z
      .string()
      .min(1)
      .max(32_767)
      .refine((path) => !path.includes('\0'))
  })
)

export const WslHostAddParams = lazyZodSchema(() =>
  z.strictObject({
    distro: WslMoveRequestSchema.shape.distro,
    startIfStopped: z.boolean().optional()
  })
)
export const WslHostIdParams = lazyZodSchema(() => z.strictObject({ environmentId: id }))
export const WslHostConnectParams = lazyZodSchema(() =>
  WslHostIdParams.extend({
    intent: z.enum(['update', 'force', 'restart-as-wsl-host']).optional(),
    withdrawPendingRemoval: z.boolean().optional()
  })
)
export const WslHostFocusParams = lazyZodSchema(() =>
  z.strictObject({ environmentId: id.nullable() })
)
export const WslHostVisibleWorkParams = lazyZodSchema(() => z.strictObject({ environmentIds: ids }))
export const WslDistroParams = lazyZodSchema(() =>
  z.strictObject({ distro: WslMoveRequestSchema.shape.distro })
)
export const WslMoveParams = lazyZodSchema(() => WslMoveRequestSchema.strict())
export const WslMoveLedgerParams = lazyZodSchema(() =>
  z.strictObject({ migrationId: id, storeId: id })
)
export const WslMoveUseLocallyParams = lazyZodSchema(() =>
  z.strictObject({ kind: z.enum(['repo', 'folder']), id, unsavedWorkspaceIds: ids.optional() })
)
export const WslMoveActionParams = lazyZodSchema(() =>
  WslDistroParams.extend({
    action: z.enum(['retry', 'not-now', 'restore']),
    unsavedWorkspaceIds: ids.optional()
  })
)
export const WslMoveSleptPanesParams = lazyZodSchema(() =>
  z.strictObject({
    requestId: id,
    sleptPanes: WslMoveRequestSchema.shape.sleptPanes.unwrap()
  })
)
