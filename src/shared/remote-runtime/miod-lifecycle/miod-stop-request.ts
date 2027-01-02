/** Stop files reach only the watching miod; signals from stale PID records could stop an unrelated reused process. */
import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { openEnum } from '../../validation/zod-salvage'

/** Plain request in the slot directory: the same graceful stop as SIGTERM. */
export const MIOD_STOP_REQUEST_FILENAME = '.miod-stop-request'
/** Prefix of an instance-bound request in the data root; older listeners never match it. */
export const MIOD_MANAGED_STOP_REQUEST_PREFIX = '.miod-managed-stop-request'
export const MIOD_MANAGED_STOP_REQUEST_MAX_BYTES = 32 * 1024
export const MIOD_STOP_RECEIPTS_DIRNAME = 'miod-stop-receipts'
export const MIOD_COMPLETE_MANAGED_STOP_FLAG = '--complete-managed-stop'
/** Names a staged request file instead of inline JSON; Windows hosts never put the JSON on argv. */
export const MIOD_MANAGED_STOP_REQUEST_FILE_FLAG = '--request-file'

/** One miod process: its PID, start time, and the instance lock record it published. */
export const MiodManagedStopInstanceSchema = lazyZodObject(() => ({
  pid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  startedAtMs: z.number().finite().nonnegative().nullable(),
  /** Linux only, copied from the lock; older clients omit it and older slots drop it. */
  linuxStartTicks: z.string().regex(/^\d+$/).max(32).optional().catch(undefined),
  bootId: z.string().min(1).max(255).optional().catch(undefined),
  nonce: z.string().min(1).max(255),
  lockPath: z.string().min(1).max(4096)
}))

// Older slots drop newer optional request fields rather than refuse the stop.
export const MiodManagedStopRequestSchema = lazyZodObject(() => ({
  schemaVersion: z.literal(1),
  transactionId: z.uuid(),
  version: z.string().min(1).max(255),
  runtimeId: z.string().min(1).max(255),
  instance: MiodManagedStopInstanceSchema,
  /** Best effort: also retire the terminal daemon if it is provably idle. Never blocks the stop. */
  retireIdleDaemon: z.literal(true).optional()
}))

export type MiodManagedStopInstance = z.infer<typeof MiodManagedStopInstanceSchema>
export type MiodManagedStopRequest = z.infer<typeof MiodManagedStopRequestSchema>

/** Equality key for a request; omits the incarnation, which an older client recovering it drops. */
export function miodManagedStopRequestKey(request: MiodManagedStopRequest): string {
  const { instance, ...rest } = MiodManagedStopRequestSchema.parse(request)
  const { linuxStartTicks: _ticks, bootId: _bootId, ...bound } = instance
  return JSON.stringify({ ...rest, instance: bound })
}
/** What a stopping miod must match before a managed request may stop it. */
export type MiodManagedStopContext = Omit<MiodManagedStopRequest, 'schemaVersion' | 'transactionId'>

const STOP_VERDICTS = ['live', 'unverifiable', 'exited'] as const
const RETIREMENT_VERDICTS = ['retired', 'live', 'unverifiable'] as const

/** The execution host's verdict; `exited` only on proof, never on silence. */
export const MiodManagedStopVerdictSchema = lazyZodSchema(() => z.enum(STOP_VERDICTS))

/** `retired` only when the daemon accepted; a busy daemon stays up and keeps its terminals. */
export const MiodDaemonRetirementVerdictSchema = lazyZodSchema(() => z.enum(RETIREMENT_VERDICTS))

// Read by clients older than the slot that printed them: unknown fields and arms degrade.
export const MiodManagedStopCompletionSchema = lazyZodObject(() => ({
  ...MiodManagedStopRequestSchema.shape,
  kind: z.literal('miod_managed_stop_completion'),
  verdict: openEnum(STOP_VERDICTS, 'unverifiable'),
  receiptPersisted: z.boolean(),
  /** For a request that asked to retire the daemon, the outcome its receipt recorded. */
  retirement: openEnum(RETIREMENT_VERDICTS, 'unverifiable').optional()
}))

/** What the stopping miod observed about its daemon, written before it exits. */
export const MiodDaemonRetirementRecordSchema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(1),
  kind: z.literal('miod_managed_stop_retirement'),
  request: MiodManagedStopRequestSchema,
  retirement: MiodDaemonRetirementVerdictSchema,
  liveSessions: z.number().int().nonnegative().nullable(),
  reason: z.string().max(4096).nullable()
}))

export const MiodCompletedStopReceiptSchema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(1),
  kind: z.literal('miod_managed_stop_completed'),
  request: MiodManagedStopRequestSchema,
  exitedAt: z.iso.datetime({ offset: true }),
  /** Present only when the request asked to retire the daemon. */
  retirement: MiodDaemonRetirementVerdictSchema.optional()
}))

export type MiodManagedStopVerdict = z.infer<typeof MiodManagedStopVerdictSchema>
export type MiodManagedStopCompletion = z.infer<typeof MiodManagedStopCompletionSchema>
export type MiodCompletedStopReceipt = z.infer<typeof MiodCompletedStopReceiptSchema>
export type MiodDaemonRetirementVerdict = z.infer<typeof MiodDaemonRetirementVerdictSchema>
export type MiodDaemonRetirementRecord = z.infer<typeof MiodDaemonRetirementRecordSchema>

export const MIOD_CANCEL_MANAGED_STOP_FLAG = '--cancel-managed-stop'
/** Readiness `health.stopRequests`: this build consumes stop files and both commands above. */
export const MIOD_STOP_REQUESTS_CAPABILITY = 1

/** Exclusive per-transaction creation ensures only miod dispatch or client cancellation can win. */
export const MiodManagedStopDecisionSchema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(1),
  kind: z.literal('miod_managed_stop_decision'),
  request: MiodManagedStopRequestSchema,
  decision: z.enum(['dispatched', 'canceled'])
}))

/** `dispatched` means miod already acted on the request; the caller must await its exit. */
export const MiodManagedStopCancellationSchema = lazyZodObject(() => ({
  ...MiodManagedStopRequestSchema.shape,
  kind: z.literal('miod_managed_stop_cancellation'),
  // Unknown degrades to `dispatched`: the caller then awaits exit rather than assume a cancel.
  outcome: openEnum(['canceled', 'dispatched'], 'dispatched')
}))

export type MiodManagedStopDecision = z.infer<typeof MiodManagedStopDecisionSchema>
export type MiodManagedStopCancellation = z.infer<typeof MiodManagedStopCancellationSchema>
