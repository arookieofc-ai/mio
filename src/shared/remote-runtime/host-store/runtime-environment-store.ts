import { environmentStoreOperation } from './runtime-environment-store-operation'

export const listEnvironments = environmentStoreOperation('listEnvironments')
export const addEnvironmentFromPairingCode = environmentStoreOperation(
  'addEnvironmentFromPairingCode'
)
export const addOrUpdateEnvironmentFromPairingCode = environmentStoreOperation(
  'addOrUpdateEnvironmentFromPairingCode'
)
export const parseRemotePairingCode = environmentStoreOperation('parseRemotePairingCode')
export const removeEnvironment = environmentStoreOperation('removeEnvironment')
export const updateEnvironmentFromPairingCode = environmentStoreOperation(
  'updateEnvironmentFromPairingCode'
)
export const replaceEnvironmentPairing = environmentStoreOperation('replaceEnvironmentPairing')
export const resolveEnvironment = environmentStoreOperation('resolveEnvironment')
export const resolveEnvironmentPairingOffer = environmentStoreOperation(
  'resolveEnvironmentPairingOffer'
)
export const markEnvironmentUsed = environmentStoreOperation('markEnvironmentUsed')
export const setEnvironmentAllowReversePeer = environmentStoreOperation(
  'setEnvironmentAllowReversePeer'
)
export const upsertReversePeerEnvironment = environmentStoreOperation(
  'upsertReversePeerEnvironment'
)

export {
  getPairingConnectionDependency,
  resolveEnvironmentFromStore
} from './runtime-environment-selection'
export type {
  AddEnvironmentArgs,
  AddEnvironmentOutcome
} from './runtime-environment-store-operations'
