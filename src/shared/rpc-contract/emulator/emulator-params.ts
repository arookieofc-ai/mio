import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

function worktreeParam() {
  return z.object({ worktree: z.string().optional() }).partial()
}

export const WorktreeParam = lazyZodSchema(worktreeParam)

function emulatorTargetFields() {
  return {
    device: z.string().optional(),
    emulator: z.string().optional(),
    worktree: z.string().optional()
  }
}

export const TapParams = lazyZodObject(() => ({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  ...emulatorTargetFields()
}))

export const GesturePoint = lazyZodObject(() => ({
  edge: z.number().int().min(0).max(4).optional(),
  type: z.enum(['begin', 'move', 'end']),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1)
}))

export const GestureParams = lazyZodObject(() => ({
  points: z.array(GesturePoint).min(2).max(64),
  ...emulatorTargetFields()
}))

export const TypeParams = lazyZodObject(() => ({
  text: z.string(),
  // The pane's paste: one pasteboard insert that keeps newlines as text.
  paste: z.boolean().optional(),
  ...emulatorTargetFields()
}))

export const ButtonParams = lazyZodObject(() => ({
  name: z.string(),
  ...emulatorTargetFields()
}))

export const RotateOrientation = lazyZodSchema(() =>
  z.enum(['portrait', 'portrait_upside_down', 'landscape_left', 'landscape_right'])
)

export const RotateParams = lazyZodObject(() => ({
  orientation: RotateOrientation,
  ...emulatorTargetFields()
}))

export const ExecParams = lazyZodObject(() => ({
  command: z.string(),
  ...emulatorTargetFields()
}))

export const LaunchParams = lazyZodObject(() => ({
  package: z.string(),
  activity: z.string().optional(),
  ...emulatorTargetFields()
}))

export const PermissionsParams = lazyZodSchema(() =>
  z
    .object({
      op: z.enum(['grant', 'revoke', 'reset']),
      package: z.string().optional(),
      permission: z.string().optional(),
      device: z.string().optional(),
      emulator: z.string().optional(),
      worktree: z.string().optional()
    })
    .superRefine((value, ctx) => {
      if (value.op === 'reset') {
        if (value.package) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['package'],
            message: 'package is not allowed for reset'
          })
        }
        if (value.permission) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['permission'],
            message: 'permission is not allowed for reset'
          })
        }
        return
      }
      if (!value.package) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['package'],
          message: 'package is required for grant/revoke'
        })
      }
      if (!value.permission) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['permission'],
          message: 'permission is required for grant/revoke'
        })
      }
    })
)

export const AxParams = lazyZodSchema(() => z.object(emulatorTargetFields()))

export const LogcatParams = lazyZodObject(() => ({
  lines: z.number().int().positive().optional(),
  filters: z.array(z.string()).optional(),
  ...emulatorTargetFields()
}))

export const AttachParams = lazyZodObject(() => ({
  userInitiated: z.boolean().optional(),
  device: z.string().optional(),
  /** Only devices of this backend: a paired desktop can show a server's iOS simulators, not its
   *  Android emulators. Older servers drop it, so their callers still check what attached. */
  backend: z.enum(['ios', 'android']).optional(),
  worktree: z.string().optional(),
  focus: z.boolean().optional()
}))

export const KillParams = lazyZodSchema(() => z.object(emulatorTargetFields()))

export const ShutdownParams = lazyZodSchema(() =>
  KillParams.extend({
    managedOnly: z.boolean().optional(),
    /** With managedOnly: stop the workspace's session only while it is still on this device, so a caller
     *  never stops a session someone else switched it to. Older servers drop it. */
    activeDevice: z.string().optional()
  })
)

export const ListParams = WorktreeParam

export const EmulatorUnregisterActiveParams = lazyZodSchema(worktreeParam)

export const EmulatorListDevicesParams = lazyZodSchema(worktreeParam)

export const EmulatorAvailabilityParams = lazyZodSchema(worktreeParam)

export const EmulatorListSimulatorsParams = lazyZodSchema(worktreeParam)
