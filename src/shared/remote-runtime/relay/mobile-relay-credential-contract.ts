import { z } from 'zod'
import { lazyStrictZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

const OpaqueIdSchema = lazyZodSchema(() => z.string().min(1).max(128))
const Base64Url32ByteSchema = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_-]{43}$/))
const EpochMsSchema = lazyZodSchema(() =>
  z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
)
const RelayHostIdSchema = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_-]{16}$/))

function isCanonicalHttpsOrigin(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && value === parsed.origin
  } catch {
    return false
  }
}

const HttpsOriginSchema = lazyZodSchema(() => z.string().refine(isCanonicalHttpsOrigin))
const v1ReqFields = () => ({ v: z.literal(1), reqId: OpaqueIdSchema })
const credentialExpiryFields = () => ({
  currentVersion: z.number().int().positive(),
  resumeExpiresAt: EpochMsSchema,
  graceExpiresAt: EpochMsSchema.optional()
})

export const PairingProvisionRelayParamsSchema = lazyStrictZodObject(() => ({
  reqId: OpaqueIdSchema,
  newResumeTokenHash: Base64Url32ByteSchema,
  expectedCurrentHash: Base64Url32ByteSchema.optional()
}))

export const PairingGetEndpointsParamsSchema = lazyStrictZodObject(() => ({
  installReqId: OpaqueIdSchema.optional(),
  resumeConfirmReqId: OpaqueIdSchema.optional()
}))

export const DeviceCredentialInstalledSchema = lazyStrictZodObject(() => ({
  ...v1ReqFields(),
  authorizationMode: z.enum(['relay-basis', 'authenticated-direct']),
  ...credentialExpiryFields()
}))

export const DeviceCredentialInstallStatusResultSchema = lazyZodSchema(() =>
  z.union([
    z.strictObject({ ...v1ReqFields(), state: z.literal('not-found') }),
    z.strictObject({
      ...v1ReqFields(),
      state: z.literal('committed'),
      result: DeviceCredentialInstalledSchema
    })
  ])
)

export const DeviceResumeConfirmedSchema = lazyStrictZodObject(() => ({
  ...v1ReqFields(),
  ...credentialExpiryFields(),
  acceptedAs: z.enum(['current', 'grace']),
  renewed: z.boolean()
}))

export const MobileRelayEndpointSchema = lazyStrictZodObject(() => ({
  v: z.literal(1),
  directorUrl: HttpsOriginSchema,
  cellUrl: HttpsOriginSchema,
  assignmentEpoch: EpochMsSchema,
  relayHostId: RelayHostIdSchema,
  e2eeFraming: z.literal(2)
}))

export const PairingGetEndpointsResultSchema = lazyStrictZodObject(() => ({
  v: z.literal(1),
  relay: MobileRelayEndpointSchema.nullable(),
  installStatus: DeviceCredentialInstallStatusResultSchema.optional(),
  resumeConfirmation: DeviceResumeConfirmedSchema.optional()
}))

export type PairingProvisionRelayParams = z.infer<typeof PairingProvisionRelayParamsSchema>
export type PairingGetEndpointsParams = z.infer<typeof PairingGetEndpointsParamsSchema>
export type DeviceCredentialInstalled = z.infer<typeof DeviceCredentialInstalledSchema>
export type DeviceCredentialInstallStatusResult = z.infer<
  typeof DeviceCredentialInstallStatusResultSchema
>
export type DeviceResumeConfirmed = z.infer<typeof DeviceResumeConfirmedSchema>
export type MobileRelayEndpoint = z.infer<typeof MobileRelayEndpointSchema>
export type PairingGetEndpointsResult = z.infer<typeof PairingGetEndpointsResultSchema>
