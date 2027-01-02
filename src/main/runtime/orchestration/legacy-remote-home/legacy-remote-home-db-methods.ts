// The DB layer's only way into this folder; keep it free of rpc and runtime imports.
import { federatedDispatchStoreMethods } from './federated-dispatch-store'
import { federatedHomeAutoReleaseStoreMethods } from './federated-home-auto-release-store'
import { federatedWorkerStartReconcileMethods } from './federated-worker-start-reconcile'
import { federationRelayImportMethods } from './federation-relay-import'

export function legacyRemoteHomeDbMethods() {
  return {
    ...federatedWorkerStartReconcileMethods(),
    ...federatedDispatchStoreMethods,
    ...federationRelayImportMethods(),
    ...federatedHomeAutoReleaseStoreMethods
  }
}

export type LegacyRemoteHomeDbMethods = ReturnType<typeof legacyRemoteHomeDbMethods>
