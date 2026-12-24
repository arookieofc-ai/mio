import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const REVERSE_PEER_ENDPOINT_PREFIX = 'reverse://peer/'

export const ReversePeerLinkSchema = lazyZodSchema(() =>
  z.object({
    deviceId: z.string().min(1),
    clientInstanceId: z.string().min(1),
    peerPublicKeyB64: z.string().min(1).optional(),
    machineName: z.string().min(1).optional()
  })
)

export type ReversePeerLink = z.infer<typeof ReversePeerLinkSchema>

export function reversePeerSentinelEndpoint(deviceId: string): string {
  return `${REVERSE_PEER_ENDPOINT_PREFIX}${encodeURIComponent(deviceId)}`
}

export function isReversePeerRuntimeEnvironment<T extends { reversePeer?: ReversePeerLink | null }>(
  environment: T
): environment is T & { reversePeer: ReversePeerLink } {
  return environment.reversePeer !== undefined && environment.reversePeer !== null
}
