// External store for pairing identity (`status.get` -> `pairedServerAsks.servers`) and cross-host source planning.
import { hostPublicKeyFingerprint } from '../transport/encryption/host-public-key-fingerprint'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import {
  botMentionServer,
  resolveCrossHostMentionSources,
  type CrossHostMentionSource
} from '../../../src/shared/bots/bot-mention-targets'
import {
  pairedServerKeyOf,
  resolvePairedServerClients,
  type PairedServerHostRead
} from '../../../src/shared/bots/paired-server-host-match'
import * as hsStore from '../../../src/shared/bots/paired-server-host-store'
import type { MobileRelayHost } from '../../../src/shared/remote-runtime/relay/mobile-relay-hosts-contract'
import type { HostCatalogEntry } from '../host-catalog/host-profile'
import { readViewBase } from '../query/host-read-client'
import {
  connectionHostStatus,
  decodeHostStatusReply,
  hostConnectionEpoch,
  readHostStatusReply
} from '../query/host-status-query'
import { isMobileMethodUnavailableError } from '../transport/rpc/mobile-method-unavailable'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import {
  relaysToServers,
  scopeRpcClientToExecutionHost
} from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { relayHostsFeed } from '../worktree/execution-hosts/relay-hosts-feed'
import { pairedServerAsksServersRead } from './host-bots-operations'
import { botClientId, hostBotsKey, relayInstall } from './host-bots-read'
import { mobileMentionReadLimiter } from './use-bot-purposes'

export type PublicHostCatalogEntry = Pick<
  HostCatalogEntry,
  'id' | 'name' | 'personalName' | 'lastKnownMachineName' | 'publicKeyB64'
>
export type PairedServerHostMeta = { machineName: string | null; sourceId: number; epoch: string }
export type PairedServerHostSnapshot = {
  read: PairedServerHostRead
  machineName: string | null
  complete: boolean
  sourceId?: number
  epoch?: string
}
export type HostTarget = CrossHostMentionSource<string> & {
  pairedHostId: string
  exec: ExecutionHostId
  rpcClient: RpcClient
}

export const mobilePairedServerHostStore = hsStore.createPairedServerHostStore<
  string,
  PairedServerHostMeta
>()

function labelOf(id: string, host?: PublicHostCatalogEntry, machineName?: string | null) {
  return host?.personalName || host?.lastKnownMachineName || machineName || host?.name || id
}

function intermediaryOf(client: RpcClient, exec: ExecutionHostId) {
  if (exec !== LOCAL_EXECUTION_HOST_ID) {
    return readViewBase(client).requestRoute?.(undefined)?.intermediary
  }
}

function pairedHostEpoch(client: RpcClient, exec: ExecutionHostId): string {
  const base = hostConnectionEpoch(client)
  const desktop = intermediaryOf(client, exec)
  if (!desktop) {
    return base
  }
  const feed = relayHostsFeed(desktop)
  return `${base}|${relayInstall(feed, exec) ?? ''}|${feed.getServerReturns(exec)?.count ?? 0}`
}

type Entry = hsStore.PairedServerHostStoreEntry<PairedServerHostMeta>
type ValidTarget = Pick<HostTarget, 'rpcClient' | 'exec' | 'installationId'>

export function isPairedSnapshotValid(
  target: ValidTarget,
  entry: Entry | undefined,
  requireEpoch = true
): entry is Entry & { meta: PairedServerHostMeta } {
  if (!entry?.read.installationId || entry.meta?.sourceId !== botClientId(target.rpcClient)) {
    return false
  }
  if (target.installationId && entry.read.installationId !== target.installationId) {
    return false
  }
  if (!requireEpoch && (target.exec === LOCAL_EXECUTION_HOST_ID || target.installationId)) {
    return true
  }
  return entry.meta.epoch === pairedHostEpoch(target.rpcClient, target.exec)
}

async function readPairedServers(client: RpcClient) {
  const reply = await pairedServerAsksServersRead.request(client).catch(() => null)
  if (!reply) {
    return null
  }
  if (!reply.ok && isMobileMethodUnavailableError(reply.error.code, reply.error.message)) {
    return []
  }
  const result = pairedServerAsksServersRead.interpret(reply)
  return result.accepted ? result.value.servers : null
}

export function requestPairedServerHost(target: HostTarget, wanted: () => boolean): Promise<void> {
  const { rpcClient, exec, hostKey, installationId } = target
  const desktop = intermediaryOf(rpcClient, exec)
  const capabilities = desktop && connectionHostStatus(desktop)?.status.capabilities
  if (
    exec !== LOCAL_EXECUTION_HOST_ID &&
    (!desktop ||
      rpcClient.carriesRpcEnvelope?.() === false ||
      (capabilities && !relaysToServers(desktop, capabilities)))
  ) {
    return Promise.resolve()
  }

  const store = mobilePairedServerHostStore
  const previous = store.getEntry(hostKey)
  if (previous && installationId && previous.read.installationId !== installationId) {
    store.deleteEntry(hostKey)
  }
  const sourceId = botClientId(rpcClient)
  const epoch = pairedHostEpoch(rpcClient, exec)
  const read = async (isWanted: () => boolean) => {
    const current = () => isWanted() && epoch === pairedHostEpoch(rpcClient, exec)
    if (!current()) {
      return undefined
    }
    const reply = await readHostStatusReply(rpcClient).catch(() => null)
    const status = reply && decodeHostStatusReply(reply)?.status
    const verifiedId = status?.hostDescriptor?.installationId?.trim()
    if (!current() || !verifiedId || !status) {
      return undefined
    }
    if (installationId && verifiedId !== installationId) {
      store.deleteEntry(hostKey)
      return undefined
    }
    const servers = await readPairedServers(rpcClient)
    if (!current()) {
      return undefined
    }
    const cached = store.getEntry(hostKey)
    const sameHost =
      isPairedSnapshotValid(target, cached) && cached.read.installationId === verifiedId
    return {
      read: {
        installationId: verifiedId,
        servers: servers ?? (sameHost ? cached.read.servers : [])
      },
      complete: servers !== null && servers.every((server) => server.supported !== null),
      meta: { machineName: status.machineName ?? null, sourceId, epoch }
    }
  }
  return store.request(
    hostKey,
    (_key, isWanted) => mobileMentionReadLimiter.run(() => read(isWanted), { wanted: isWanted }),
    { wanted, flightKey: `${sourceId}\0${epoch}` }
  )
}

export function buildRelayedServerTargets(
  pairedHostId: string,
  pairedClient: RpcClient | null,
  relayHosts: readonly MobileRelayHost[] | null,
  connected = pairedClient?.getState() === 'connected',
  hostCapabilities?: readonly string[]
): HostTarget[] {
  if (!pairedClient || !relayHosts?.length) {
    return []
  }
  const capabilities =
    hostCapabilities ?? connectionHostStatus(pairedClient)?.status.capabilities ?? []
  if (!relaysToServers(pairedClient, capabilities)) {
    return []
  }
  const out: HostTarget[] = []
  for (const s of relayHosts) {
    const server = botMentionServer(s.hostId)
    if (server) {
      out.push({
        hostKey: hostBotsKey(pairedHostId, s.hostId),
        pairedHostId,
        exec: s.hostId,
        rpcClient: scopeRpcClientToExecutionHost(pairedClient, s.hostId),
        installationId: s.installationId?.trim() || null,
        server,
        hostLabel: s.label,
        offline: !connected || s.relay !== 'ready'
      })
    }
  }
  return out
}

export function buildPairingTargets(
  pairedHostId: string,
  pairedClient: RpcClient | null,
  serverTargets: readonly HostTarget[],
  allClients: readonly { hostId: string; client: RpcClient; connected?: boolean }[],
  catalogById: ReadonlyMap<string, PublicHostCatalogEntry>,
  pairedConnected = pairedClient?.getState() === 'connected'
): HostTarget[] {
  const byKey = new Map<string, HostTarget>()
  const add = (hostId: string, client: RpcClient, connected: boolean) => {
    const hostKey = hostBotsKey(hostId, LOCAL_EXECUTION_HOST_ID)
    if (!byKey.has(hostKey)) {
      byKey.set(hostKey, {
        hostKey,
        pairedHostId: hostId,
        exec: LOCAL_EXECUTION_HOST_ID,
        rpcClient: client,
        hostLabel: labelOf(hostId, catalogById.get(hostId)),
        offline: !connected
      })
    }
  }
  if (pairedClient) {
    add(pairedHostId, pairedClient, pairedConnected)
  }
  for (const e of allClients) {
    add(e.hostId, e.client, e.connected ?? e.client.getState() === 'connected')
  }
  if (pairedClient) {
    for (const s of serverTargets) {
      byKey.set(s.hostKey, s)
    }
  }
  return [...byKey.values()]
}

export function resolveMobileCrossHostSources(p: {
  hostKey: string
  pairedHostId: string
  activeEnvId: string | null
  activeInstallId: string | null
  serverTargets: readonly HostTarget[]
  pairingTargets: readonly HostTarget[]
  snapshots: ReadonlyMap<string, PairedServerHostSnapshot>
  catalogById: ReadonlyMap<string, PublicHostCatalogEntry>
}): HostTarget[] {
  const byKey = new Map(p.pairingTargets.map((t) => [t.hostKey, t]))
  const reads = new Map<string, PairedServerHostRead>()
  for (const [k, s] of p.snapshots) {
    const t = byKey.get(k)
    const srcOk = !t || s.sourceId === undefined || s.sourceId === botClientId(t.rpcClient)
    const instOk = !t?.installationId || s.read.installationId === t.installationId
    if (s.read.installationId && srcOk && instOk) {
      reads.set(k, s.read)
    }
  }
  const pubKey = p.catalogById.get(p.pairedHostId)?.publicKeyB64 ?? ''
  let key = p.activeEnvId ? null : hostPublicKeyFingerprint(pubKey)
  if (!key && !p.activeEnvId && p.activeInstallId) {
    for (const c of p.pairingTargets) {
      if (c.hostKey === p.hostKey || c.exec !== LOCAL_EXECUTION_HOST_ID) {
        continue
      }
      const m = relayHostsFeed(c.rpcClient)
        .getAllSnapshot()
        ?.find((s) => s.installationId === p.activeInstallId)
      const envId = m ? botMentionServer(m.hostId) : null
      key = envId ? pairedServerKeyOf(reads.get(c.hostKey), envId) : null
      if (key) {
        break
      }
    }
  }
  const clientSources: HostTarget[] = []
  for (const [k, inst] of resolvePairedServerClients({
    reads,
    serverHostId: p.hostKey,
    localHostId: hostBotsKey(p.pairedHostId),
    environmentId: p.activeEnvId,
    directServerKey: key
  })) {
    const c = byKey.get(k)
    if (!c) {
      continue
    }
    const m = p.snapshots.get(k)?.machineName ?? null
    clientSources.push({
      ...c,
      server: undefined,
      installationId: inst,
      client: inst,
      hostLabel:
        c.exec === LOCAL_EXECUTION_HOST_ID
          ? labelOf(c.pairedHostId, p.catalogById.get(c.pairedHostId), m)
          : c.hostLabel
    })
  }
  return resolveCrossHostMentionSources({
    activeHostKey: p.hostKey,
    activeInstallationId: p.activeInstallId,
    serverSources: p.activeEnvId ? [] : p.serverTargets,
    clientSources
  })
}
