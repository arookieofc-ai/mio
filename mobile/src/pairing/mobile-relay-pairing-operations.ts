import {
  DeviceCredentialInstalledSchema,
  PairingGetEndpointsResultSchema
} from '../../../src/shared/remote-runtime/relay/mobile-relay-credential-contract'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

// Preserve unwrapped transport rejections and avoid retries: lost mutation replies must retain unknown/cutover identity.
// Keep the shipped strict shared credential schemas for this native pairing boundary.

// Provision by stable reqId for idempotency; callers handle old-host unavailability before interpreting refusals.
export const relayCredentialProvision = deferredRpc.requireResultOrThrow({
  name: 'pairing.provision-relay-credential',
  method: 'pairing.provisionRelay',
  read: rpcResultVariant('credential-installed', DeviceCredentialInstalledSchema)
})

// Promote credentials only from authoritative install status; provision alone never establishes a committed install.
export const relayPairingEndpointsRead = deferredRpc.requireResultOrThrow({
  name: 'pairing.relay-endpoints',
  method: 'pairing.getEndpoints',
  read: rpcResultVariant('pairing-endpoints', PairingGetEndpointsResultSchema)
})
