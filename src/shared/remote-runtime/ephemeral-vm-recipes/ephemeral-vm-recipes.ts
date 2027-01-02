import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { parsePairingCode } from '../pairing/pairing'
import {
  MAX_SSH_RELAY_GRACE_PERIOD_SECONDS,
  MIN_SSH_RELAY_GRACE_PERIOD_SECONDS
} from '../ssh/ssh-types'
import { assertJsonTextStructureWithinLimits } from '../../json-stream/json-text-structure-limit'
import { ephemeralVmFailure, type EphemeralVmFailure } from './ephemeral-vm-failure-copy'

const JsonValueSchema: z.ZodType<JsonValue> = lazyZodSchema(() =>
  z.lazy(() =>
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(JsonValueSchema),
      z.record(z.string(), JsonValueSchema)
    ])
  )
)

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export const EPHEMERAL_VM_RECIPE_JSON_STRUCTURE_LIMITS = {
  structuralTokens: 256 * 1024,
  nestingDepth: 64
} as const

const SavedPortForwardSchema = lazyStrictZodObject(() => ({
  localPort: z.number().int().min(1).max(65535),
  remoteHost: z.string().min(1),
  remotePort: z.number().int().min(1).max(65535),
  label: z.string().min(1).optional()
}))

export const EphemeralVmRecipeSshTargetSchema = lazyStrictZodObject(() => ({
  label: z.string().min(1),
  configHost: z.string().min(1).optional(),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string(),
  identityFile: z.string().min(1).optional(),
  identityAgent: z.string().min(1).optional(),
  identitiesOnly: z.boolean().optional(),
  proxyCommand: z.string().min(1).optional(),
  jumpHost: z.string().min(1).optional(),
  relayGracePeriodSeconds: z
    .number()
    .int()
    .refine(
      (value) =>
        value === 0 ||
        (value >= MIN_SSH_RELAY_GRACE_PERIOD_SECONDS &&
          value <= MAX_SSH_RELAY_GRACE_PERIOD_SECONDS),
      `Relay grace period must be 0 or between ${MIN_SSH_RELAY_GRACE_PERIOD_SECONDS} and ${MAX_SSH_RELAY_GRACE_PERIOD_SECONDS} seconds.`
    )
    .optional(),
  portForwards: z.array(SavedPortForwardSchema).optional()
}))

const EphemeralVmRecipeMioServerConnectionSchema = lazyZodSchema(() =>
  z
    .object({
      type: z.literal('mio-server'),
      pairingCode: z.string().min(1),
      projectRoot: z.string().min(1)
    })
    .strict()
)

const EphemeralVmRecipeSshConnectionSchema = lazyStrictZodObject(() => ({
  type: z.literal('ssh'),
  target: EphemeralVmRecipeSshTargetSchema,
  projectRoot: z.string().min(1)
}))

export const EphemeralVmRecipeConnectionSchema = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    EphemeralVmRecipeMioServerConnectionSchema,
    EphemeralVmRecipeSshConnectionSchema
  ])
)

export type EphemeralVmRecipeConnection = z.infer<typeof EphemeralVmRecipeConnectionSchema>

export const EphemeralVmRecipeLegacyResultSchema = lazyZodSchema(() =>
  z
    .object({
      schemaVersion: z.literal(1),
      pairingCode: z.string().min(1),
      projectRoot: z.string().min(1),
      userData: z.record(z.string(), JsonValueSchema).optional()
    })
    .strict()
)

export const EphemeralVmRecipeConnectionResultSchema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(1),
  connection: EphemeralVmRecipeConnectionSchema,
  userData: z.record(z.string(), JsonValueSchema).optional()
}))

export const EphemeralVmRecipeProvisionedRootLegacyResultSchema = lazyZodSchema(() =>
  z
    .object({
      schemaVersion: z.literal(2),
      checkoutMode: z.literal('provisioned-root'),
      pairingCode: z.string().min(1),
      projectRoot: z.string().min(1),
      userData: z.record(z.string(), JsonValueSchema).optional()
    })
    .strict()
)

export const EphemeralVmRecipeProvisionedRootConnectionResultSchema = lazyStrictZodObject(() => ({
  schemaVersion: z.literal(2),
  checkoutMode: z.literal('provisioned-root'),
  connection: EphemeralVmRecipeConnectionSchema,
  userData: z.record(z.string(), JsonValueSchema).optional()
}))

export const EphemeralVmRecipeResultSchema = lazyZodSchema(() =>
  z.union([
    EphemeralVmRecipeLegacyResultSchema,
    EphemeralVmRecipeConnectionResultSchema,
    EphemeralVmRecipeProvisionedRootLegacyResultSchema,
    EphemeralVmRecipeProvisionedRootConnectionResultSchema
  ])
)

export type EphemeralVmRecipeResult = z.infer<typeof EphemeralVmRecipeResultSchema>

export type EphemeralVmRecipeResultParseResult =
  | { ok: true; result: EphemeralVmRecipeResult }
  | ({ ok: false } & EphemeralVmFailure)

export type EphemeralVmRecipeDoctorCheckStatus = 'pass' | 'warn' | 'fail'

export type EphemeralVmRecipeDoctorCheck = {
  id: string
  status: EphemeralVmRecipeDoctorCheckStatus
  message: string
  remediation?: string
}

export type EphemeralVmRecipeDoctorResult = {
  recipeId: string
  repoPath: string
  ok: boolean
  checks: EphemeralVmRecipeDoctorCheck[]
}

export function parseEphemeralVmRecipeResult(stdout: string): EphemeralVmRecipeResultParseResult {
  const trimmed = stdout.trim()
  if (!trimmed) {
    return { ok: false, ...ephemeralVmFailure('recipeResultMissing') }
  }
  let parsed: unknown
  try {
    assertJsonTextStructureWithinLimits(trimmed, EPHEMERAL_VM_RECIPE_JSON_STRUCTURE_LIMITS)
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, ...ephemeralVmFailure('recipeResultNotJsonObject') }
  }
  const result = EphemeralVmRecipeResultSchema.safeParse(parsed)
  if (!result.success) {
    return { ok: false, error: result.error.issues[0]?.message ?? 'Invalid recipe result.' }
  }
  const connection = getEphemeralVmRecipeResultConnection(result.data)
  if (connection.type === 'mio-server' && !parsePairingCode(connection.pairingCode)) {
    return { ok: false, ...ephemeralVmFailure('recipeResultPairingCodeInvalid') }
  }
  if (!isAbsoluteRuntimePath(connection.projectRoot)) {
    return { ok: false, ...ephemeralVmFailure('recipeResultProjectRootNotAbsolute') }
  }
  return { ok: true, result: result.data }
}

export function getEphemeralVmRecipeResultConnection(
  result: EphemeralVmRecipeResult
): EphemeralVmRecipeConnection {
  if ('connection' in result) {
    return result.connection
  }
  return {
    type: 'mio-server',
    pairingCode: result.pairingCode,
    projectRoot: result.projectRoot
  }
}

export function getEphemeralVmRecipeResultProjectRoot(result: EphemeralVmRecipeResult): string {
  return getEphemeralVmRecipeResultConnection(result).projectRoot
}

export function getEphemeralVmRecipeResultCheckoutMode(
  result: EphemeralVmRecipeResult
): 'mio-worktree' | 'provisioned-root' {
  return result.schemaVersion === 2 ? 'provisioned-root' : 'mio-worktree'
}

export function isAbsoluteRuntimePath(path: string): boolean {
  return (
    path.startsWith('/') ||
    /^[A-Za-z]:[\\/]/.test(path) ||
    path.startsWith('\\\\') ||
    path.startsWith('//')
  )
}
