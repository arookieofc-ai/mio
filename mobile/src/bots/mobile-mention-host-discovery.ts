import { loadHostCatalog } from '../host-catalog/host-store'
import { connectionHostStatus } from '../query/host-status-query'
import type { RpcClientContextValue } from '../transport/connection/rpc-client-context-contract'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { RelayHostsFeed } from '../worktree/execution-hosts/relay-hosts-feed'
import { hostBotsKey } from './host-bots-read'
import type { retainMentionHosts } from './mobile-cross-host-purposes'
import {
  buildPairingTargets,
  buildRelayedServerTargets,
  isPairedSnapshotValid,
  type PublicHostCatalogEntry,
  mobilePairedServerHostStore,
  requestPairedServerHost,
  resolveMobileCrossHostSources,
  type HostTarget,
  type PairedServerHostSnapshot
} from './paired-server-host-query'
import { mobileMentionReadLimiter } from './use-bot-purposes'

async function loadPublicHostCatalog(): Promise<ReadonlyMap<string, PublicHostCatalogEntry>> {
  const list = await loadHostCatalog()
  return new Map(
    list.map(({ id, name, personalName, lastKnownMachineName, publicKeyB64 }) => [
      id,
      { id, name, personalName, lastKnownMachineName, publicKeyB64 }
    ])
  )
}

type Discovery = {
  client: RpcClient
  desktop: RpcClient | null
  pairedHostId: string
  hostKey: string
  activeEnvId: string | null
  activeInstallId: string | null
  rpc: RpcClientContextValue | null
  feed: RelayHostsFeed | null
  capabilities: readonly string[]
  reader: ReturnType<typeof retainMentionHosts>
  wanted: () => boolean
  publish: (sources: readonly HostTarget[]) => void
}

export async function discoverMentionHosts({
  client,
  desktop,
  pairedHostId,
  hostKey,
  activeEnvId,
  activeInstallId,
  rpc,
  feed,
  capabilities,
  reader,
  wanted,
  publish
}: Discovery): Promise<void> {
  const peers =
    rpc
      ?.getAllClients()
      .filter((peer) => peer.hostId !== pairedHostId)
      .map((peer) => ({ ...peer, connected: rpc.getState(peer.hostId) === 'connected' })) ?? []
  const keys = new Set([
    hostKey,
    hostBotsKey(pairedHostId),
    ...peers.map((peer) => hostBotsKey(peer.hostId))
  ])
  reader.retain(keys)
  const connected = desktop?.getState() === 'connected'
  let hosts = feed?.getAllSnapshot() ?? null
  if (!hosts && feed && connected) {
    hosts = (await mobileMentionReadLimiter.run(() => feed.readAll(), { wanted })) ?? null
    if (!wanted()) {
      return
    }
  }
  const serverTargets = buildRelayedServerTargets(
    pairedHostId,
    desktop,
    hosts ?? feed?.getLastReadSnapshot() ?? null,
    connected && hosts !== null,
    capabilities
  )
  for (const server of serverTargets) {
    keys.add(server.hostKey)
  }
  reader.replace(keys)

  const installationId =
    activeInstallId ?? connectionHostStatus(client)?.status.hostDescriptor?.installationId
  const servers = activeEnvId ? [] : serverTargets
  const base = {
    hostKey,
    pairedHostId,
    activeEnvId,
    activeInstallId: installationId ?? null,
    serverTargets: servers
  }
  // The desktop's own relays can be shown while independent client pairings are verified.
  publish(
    resolveMobileCrossHostSources({
      ...base,
      pairingTargets: [],
      snapshots: new Map(),
      catalogById: new Map()
    })
  )
  if (activeEnvId === null && !peers.length) {
    return
  }

  const catalogById = await loadPublicHostCatalog().catch(() => new Map())
  if (!wanted()) {
    return
  }
  const pairingTargets = buildPairingTargets(
    pairedHostId,
    desktop,
    serverTargets,
    peers,
    catalogById,
    connected
  )
  await Promise.all(
    pairingTargets
      .filter((target) => !target.offline)
      .map((target) => requestPairedServerHost(target, wanted))
  )
  if (!wanted()) {
    return
  }
  const snapshots = new Map<string, PairedServerHostSnapshot>()
  for (const target of pairingTargets) {
    const entry = mobilePairedServerHostStore.getEntry(target.hostKey)
    if (isPairedSnapshotValid(target, entry, !target.offline)) {
      snapshots.set(target.hostKey, { ...entry, ...entry.meta })
    }
  }
  publish(
    resolveMobileCrossHostSources({
      ...base,
      activeInstallId: installationId ?? snapshots.get(hostKey)?.read.installationId ?? null,
      pairingTargets,
      snapshots,
      catalogById
    })
  )
}
