import { randomUUID } from 'node:crypto'
import {
  isReversePeerRuntimeEnvironment,
  reversePeerSentinelEndpoint
} from '../host-catalog/reverse-peer-environment'
import {
  KnownRuntimeEnvironmentSchema,
  type KnownRuntimeEnvironment,
  type PersistedRuntimeEnvironment
} from '../host-catalog/runtime-environments'
import { findCollidingEnvironmentName } from '../host-catalog/runtime-environment-name-collision'
import { resolveEnvironmentFromStore } from './runtime-environment-selection'
import {
  readCurrentRuntimeEnvironmentSidecarEntry,
  writeRuntimeEnvironmentSidecarEntry
} from './runtime-environment-sidecar'
import {
  readEnvironmentStore,
  readPersistedEnvironmentStore,
  writeEnvironmentStore
} from './runtime-environment-store-file'

const REVERSE_PEER_FALLBACK_PUBLIC_KEY = 'reverse-peer'

export type UpsertReversePeerEnvironmentArgs = {
  deviceId: string
  clientInstanceId: string
  machineName: string
  runtimeId: string
  peerPublicKeyB64?: string
  now?: number
}

function uniqueEnvironmentName(
  environments: readonly PersistedRuntimeEnvironment[],
  preferredName: string,
  ignoreEnvironmentId?: string
): string {
  const trimmed = preferredName.trim() || 'Peer Computer'
  const others = ignoreEnvironmentId
    ? environments.filter((entry) => entry.id !== ignoreEnvironmentId)
    : environments
  if (!findCollidingEnvironmentName(others, trimmed)) {
    return trimmed
  }
  for (let suffix = 2; suffix < 1000; suffix++) {
    const candidate = `${trimmed} (${suffix})`
    if (!findCollidingEnvironmentName(others, candidate)) {
      return candidate
    }
  }
  return `${trimmed} (${randomUUID().slice(0, 6)})`
}

/** Sets or clears whether this client permits the remote server to send reverse RPCs over this connection. */
export function setEnvironmentAllowReversePeer(
  userDataPath: string,
  selector: string,
  allowReversePeer: boolean
): KnownRuntimeEnvironment {
  const store = readPersistedEnvironmentStore(userDataPath)
  const known = resolveEnvironmentFromStore(readEnvironmentStore(userDataPath), selector)
  const persisted = resolveEnvironmentFromStore(store, known.id)
  const currentSidecar = readCurrentRuntimeEnvironmentSidecarEntry(userDataPath, persisted)
  const restSidecar = currentSidecar
    ? (({ binding: _binding, allowReversePeer: _prev, ...rest }) => rest)(currentSidecar)
    : {}
  const nextSidecar = allowReversePeer ? { ...restSidecar, allowReversePeer: true } : restSidecar
  writeRuntimeEnvironmentSidecarEntry(userDataPath, store.environments, persisted, nextSidecar)
  return resolveEnvironmentFromStore(readEnvironmentStore(userDataPath), known.id)
}

/**
 * Creates or updates a persisted reverse-peer environment on the listening server when a bidirectional
 * peer registers itself over its inbound E2EE connection. Reconnecting peers reuse the same entry.
 */
export function upsertReversePeerEnvironment(
  userDataPath: string,
  args: UpsertReversePeerEnvironmentArgs
): KnownRuntimeEnvironment {
  const now = args.now ?? Date.now()
  const persistedStore = readPersistedEnvironmentStore(userDataPath, { recoverBlankStore: true })
  const knownStore = readEnvironmentStore(userDataPath, { recoverBlankStore: true })
  const existing = knownStore.environments.find(
    (entry) =>
      isReversePeerRuntimeEnvironment(entry) &&
      (entry.reversePeer.deviceId === args.deviceId ||
        entry.reversePeer.clientInstanceId === args.clientInstanceId)
  )

  const reversePeer = {
    deviceId: args.deviceId,
    clientInstanceId: args.clientInstanceId,
    ...(args.peerPublicKeyB64 ? { peerPublicKeyB64: args.peerPublicKeyB64 } : {}),
    ...(args.machineName.trim() ? { machineName: args.machineName.trim() } : {})
  }

  if (existing) {
    const persistedExisting = persistedStore.environments.find((entry) => entry.id === existing.id)
    if (persistedExisting) {
      const currentSidecar = readCurrentRuntimeEnvironmentSidecarEntry(
        userDataPath,
        persistedExisting
      )
      const { binding: _binding, ...restSidecar } = currentSidecar ?? { binding: undefined }
      const updatedPersisted: PersistedRuntimeEnvironment = {
        ...persistedExisting,
        updatedAt: now,
        runtimeId: args.runtimeId,
        lastUsedAt: now
      }
      const nextEnvironments = persistedStore.environments.map((entry) =>
        entry.id === updatedPersisted.id ? updatedPersisted : entry
      )
      writeEnvironmentStore(userDataPath, { version: 1, environments: nextEnvironments })
      writeRuntimeEnvironmentSidecarEntry(userDataPath, nextEnvironments, updatedPersisted, {
        ...restSidecar,
        runtimeId: args.runtimeId,
        reversePeer
      })
      return resolveEnvironmentFromStore(readEnvironmentStore(userDataPath), updatedPersisted.id)
    }
  }

  const id = randomUUID()
  const endpointId = `reverse-${id}`
  const name = uniqueEnvironmentName(persistedStore.environments, args.machineName)
  const createdPersisted: PersistedRuntimeEnvironment = KnownRuntimeEnvironmentSchema.parse({
    id,
    name,
    createdAt: now,
    updatedAt: now,
    pairingRevision: now,
    pairedDeviceId: args.deviceId,
    lastUsedAt: now,
    runtimeId: args.runtimeId,
    endpoints: [
      {
        id: endpointId,
        kind: 'websocket',
        label: 'Reverse Peer',
        endpoint: reversePeerSentinelEndpoint(args.deviceId),
        deviceToken: 'reverse-peer',
        publicKeyB64: args.peerPublicKeyB64 ?? REVERSE_PEER_FALLBACK_PUBLIC_KEY
      }
    ],
    preferredEndpointId: endpointId
  })
  const nextEnvironments = [...persistedStore.environments, createdPersisted].sort((a, b) =>
    a.name.localeCompare(b.name)
  )
  writeEnvironmentStore(userDataPath, { version: 1, environments: nextEnvironments })
  writeRuntimeEnvironmentSidecarEntry(userDataPath, nextEnvironments, createdPersisted, {
    runtimeId: args.runtimeId,
    reversePeer
  })
  return resolveEnvironmentFromStore(readEnvironmentStore(userDataPath), id)
}
