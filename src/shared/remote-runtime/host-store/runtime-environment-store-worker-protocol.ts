import type { RemoteServerPairingFailureFields } from '../pairing/remote-server-pairing-failure-copy'
import type { SecurePathHardeningReport } from '../../secure-storage/secure-path-hardening-report'
import type * as core0 from './runtime-environment-store-operations'
import type * as core1 from './runtime-environment-managed-miod-operations'
import type * as core2 from './runtime-environment-ssh-access-operations'
import type * as core3 from './runtime-environment-wsl-host-operations'
import type * as core4 from './runtime-environment-resume-pairing-operations'
import type * as core5 from './runtime-environment-store-records'
import type * as core6 from './wsl-host-deployment-store'
import type * as core7 from './runtime-environment-reverse-peer-operations'

export type EnvironmentStoreOperations = {
  listEnvironments: typeof core0.listEnvironments
  addEnvironmentFromPairingCode: typeof core0.addEnvironmentFromPairingCode
  addOrUpdateEnvironmentFromPairingCode: typeof core0.addOrUpdateEnvironmentFromPairingCode
  parseRemotePairingCode: typeof core0.parseRemotePairingCode
  removeEnvironment: typeof core0.removeEnvironment
  updateEnvironmentFromPairingCode: typeof core0.updateEnvironmentFromPairingCode
  replaceEnvironmentPairing: typeof core0.replaceEnvironmentPairing
  resolveEnvironment: typeof core0.resolveEnvironment
  resolveEnvironmentPairingOffer: typeof core0.resolveEnvironmentPairingOffer
  markEnvironmentUsed: typeof core0.markEnvironmentUsed
  addManagedMiodEnvironment: typeof core1.addManagedMiodEnvironment
  removeManagedMiodEnvironment: typeof core1.removeManagedMiodEnvironment
  refreshManagedMiodPairing: typeof core1.refreshManagedMiodPairing
  moveManagedMiodLocalPort: typeof core1.moveManagedMiodLocalPort
  recordManagedMiodMigration: typeof core1.recordManagedMiodMigration
  prepareRuntimeEnvironmentSshAccessLink: typeof core2.prepareRuntimeEnvironmentSshAccessLink
  linkVerifiedRuntimeEnvironmentSshAccess: typeof core2.linkVerifiedRuntimeEnvironmentSshAccess
  prepareRuntimeEnvironmentSshAccessUnlink: typeof core2.prepareRuntimeEnvironmentSshAccessUnlink
  completeRuntimeEnvironmentSshAccessUnlink: typeof core2.completeRuntimeEnvironmentSshAccessUnlink
  cancelRuntimeEnvironmentSshAccessLink: typeof core2.cancelRuntimeEnvironmentSshAccessLink
  findWslHostDeployment: typeof core3.findWslHostDeployment
  addWslHostEnvironment: typeof core3.addWslHostEnvironment
  refreshWslHostPairing: typeof core3.refreshWslHostPairing
  reconcileWslHostBridgePorts: typeof core3.reconcileWslHostBridgePorts
  setWslHostPendingStop: typeof core3.setWslHostPendingStop
  removeWslHostEnvironment: typeof core3.removeWslHostEnvironment
  refreshEnvironmentFromResumePairingCode: typeof core4.refreshEnvironmentFromResumePairingCode
  readEnvironmentStoreRecords: typeof core5.readEnvironmentStoreRecords
  readWslHostDeployments: typeof core6.readWslHostDeployments
  setEnvironmentAllowReversePeer: typeof core7.setEnvironmentAllowReversePeer
  upsertReversePeerEnvironment: typeof core7.upsertReversePeerEnvironment
}

export type EnvironmentStoreCommand = {
  [Operation in keyof EnvironmentStoreOperations]: {
    operation: Operation
    args: Parameters<EnvironmentStoreOperations[Operation]>
  }
}[keyof EnvironmentStoreOperations]

export type EnvironmentStoreSuccess = {
  [Operation in keyof EnvironmentStoreOperations]: {
    operation: Operation
    value: ReturnType<EnvironmentStoreOperations[Operation]>
  }
}[keyof EnvironmentStoreOperations]

export type EnvironmentStoreRequest = {
  id: number
  servingWsl: boolean
  commands: EnvironmentStoreCommand[]
}
export type EnvironmentStoreError = {
  name: string
  message: string
  code?: string
  pairingFailure?: RemoteServerPairingFailureFields
}
export type EnvironmentStoreResponse = {
  kind: 'response'
  id: number
  writes: number
  results: (
    | { ok: true; result: EnvironmentStoreSuccess }
    | { ok: false; error: EnvironmentStoreError }
  )[]
}

export type EnvironmentStoreMessage =
  | EnvironmentStoreResponse
  | {
      kind: 'hardening'
      entry: SecurePathHardeningReport
    }
  | { kind: 'warning'; message: string }
