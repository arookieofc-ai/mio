import { DaemonRequestNotWrittenError } from '../daemon/protocol/daemon-errors'
import { isDaemonRestartInFlight } from '../daemon/providers/lifecycle/daemon-restart-state'
import type { DaemonClient } from '../daemon/transport/client/daemon-client'
import type { ProviderRelaySpawnResult } from '../daemon/protocol/daemon-provider-relay-protocol'
import { KeptProviderRelayUnreachableError } from './provider-relay-kept-rebind'
import { ProviderRelayNoSpawnError } from './provider-relay-no-spawn'
import { providerRelayRoute, type ProviderRelayRoute } from './provider-relay-route'

type Socket = Pick<
  DaemonClient,
  'getDaemonIdentity' | 'getAuthenticatedConnectionGeneration' | 'isConnected'
>

export function preparedRelayConnection(client: Socket) {
  const instance = client.getDaemonIdentity()?.launchNonce
  const generation = client.getAuthenticatedConnectionGeneration()
  return () => {
    if (!instance || !generation || generation !== client.getAuthenticatedConnectionGeneration()) {
      return 'changed'
    }
    const current = client.getDaemonIdentity()
    if (!client.isConnected() && !current) {
      return 'disconnected'
    }
    return client.isConnected() && current?.launchNonce === instance ? 'connected' : 'changed'
  }
}

export async function dispatchPreparedRelay(
  route: ProviderRelayRoute,
  client: DaemonClient,
  connection: ReturnType<typeof preparedRelayConnection>,
  chatKey: string,
  beforeSpawn: (() => Promise<void>) | undefined,
  spawn: () => Promise<ProviderRelaySpawnResult>
) {
  const current = () => providerRelayRoute() === route && !isDaemonRestartInFlight()
  const latest = await route.current().catch(() => null)
  await beforeSpawn?.()
  if (!current() || latest !== client || connection() === 'changed') {
    throw new KeptProviderRelayUnreachableError(chatKey)
  }
  if (connection() === 'disconnected') {
    throw new ProviderRelayNoSpawnError(chatKey, 'no-control-socket')
  }
  let result: ProviderRelaySpawnResult
  try {
    result = await spawn()
  } catch (error) {
    if (
      error instanceof DaemonRequestNotWrittenError &&
      current() &&
      connection() === 'disconnected'
    ) {
      throw new ProviderRelayNoSpawnError(chatKey, 'no-control-socket')
    }
    // A lost reply can hide a running process. Local fallback would start a second agent.
    throw new KeptProviderRelayUnreachableError(chatKey)
  }
  if (
    'refused' in result &&
    result.refused === 'unavailable' &&
    result.noSpawn === 'daemon-pre-spawn-refusal'
  ) {
    if (current() && connection() === 'connected') {
      throw new ProviderRelayNoSpawnError(chatKey, result.noSpawn)
    }
    throw new KeptProviderRelayUnreachableError(chatKey)
  }
  return result
}
