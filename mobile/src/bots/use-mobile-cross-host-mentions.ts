import { useEffect, useRef, useState } from 'react'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import { botMentionServer } from '../../../src/shared/bots/bot-mention-targets'
import { createColdBatchCoalescer } from '../../../src/shared/bots/paired-host-read-limiter'
import { MOBILE_RELAY_HOSTS_CHANGED_EVENT_RUNTIME_CAPABILITY } from '../../../src/shared/remote-runtime/relay/mobile-desktop-relay-contract'
import { useOptionalHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import { subscribeHostListLoadRevision } from '../host-catalog/host-list-load-sharing'
import type { Translate } from '../i18n/mobile-i18n'
import { readViewBase } from '../query/host-read-client'
import { connectionHostStatus } from '../query/host-status-query'
import type { MentionBot } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bots'
import { useOptionalRpcClientContext } from '../transport/connection/rpc-client-context-contract'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { relaysToServers } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { relayHostsFeed } from '../worktree/execution-hosts/relay-hosts-feed'
import { subscribeHostBots } from './host-bot-store'
import { botClientId } from './host-bots-read'
import {
  cachedMentionRows,
  loadMentionHost,
  needsMentionRead,
  retainMentionHosts,
  type MentionHostRows
} from './mobile-cross-host-purposes'
import { discoverMentionHosts } from './mobile-mention-host-discovery'
import type { HostTarget } from './paired-server-host-query'

const noBots: readonly MentionBot[] = []
const noCapabilities: readonly string[] = []

type MentionScope = {
  open: boolean
  enabled: boolean
  client: RpcClient | null
  hostKey: string | null
  pairedHostId: string | null
  executionHost?: ExecutionHostId
  t: Translate
}

export function useMobileCrossHostMentions({
  open,
  enabled,
  client,
  hostKey,
  pairedHostId,
  t,
  executionHost = LOCAL_EXECUTION_HOST_ID
}: MentionScope): readonly MentionBot[] {
  const rpc = useOptionalRpcClientContext()
  const gates = useOptionalHostProtocolGates()
  const activeEnvId = botMentionServer(executionHost)
  const desktop =
    activeEnvId && client
      ? (readViewBase(client).requestRoute?.(undefined)?.intermediary ??
        rpc?.getAllClients().find((peer) => peer.hostId === pairedHostId)?.client ??
        null)
      : client
  const capabilities =
    (activeEnvId ? undefined : gates?.hostCapabilities) ??
    (desktop && connectionHostStatus(desktop)?.status.capabilities) ??
    noCapabilities
  const activeInstallId = gates?.hostInstallationId ?? null
  const relay = desktop && relaysToServers(desktop, capabilities) ? desktop : null
  const scope =
    enabled && client && hostKey && pairedHostId
      ? JSON.stringify([
          hostKey,
          pairedHostId,
          botClientId(client),
          activeInstallId,
          activeEnvId,
          !!relay
        ])
      : null
  const [published, setPublished] = useState<{ scope: string; bots: readonly MentionBot[] } | null>(
    null
  )
  const readerRef = useRef<ReturnType<typeof retainMentionHosts> | null>(null)
  useEffect(() => {
    if (!scope) {
      return
    }
    const reader = retainMentionHosts()
    readerRef.current = reader
    return () => {
      readerRef.current = null
      reader.release()
      setPublished(null)
    }
  }, [scope])

  useEffect(() => {
    const reader = readerRef.current
    if (!reader || !open || !scope || !client || !hostKey || !pairedHostId) {
      return
    }
    const feed = relay ? relayHostsFeed(relay) : null
    const subscriptions = new Map<string, () => void>()
    const rows = new Map<string, MentionHostRows>()
    const pending = new Set<string>()
    let targets = new Map<string, HostTarget>()
    let generation = 0
    let disposed = false

    function publish() {
      if (disposed || !scope) {
        return
      }
      const bots = [...targets.keys()].flatMap((key) => rows.get(key)?.rows ?? [])
      setPublished({ scope, bots })
    }
    const batch = createColdBatchCoalescer({ onFlush: publish })

    function update(target: HostTarget) {
      const key = target.hostKey
      const previous = rows.get(key)
      const next = cachedMentionRows(target, feed, t, previous)
      if (next) {
        rows.set(key, next)
      } else {
        rows.delete(key)
      }
      return previous !== next
    }

    function reconcile(sources: readonly HostTarget[], wanted: () => boolean) {
      if (!wanted()) {
        return
      }
      targets = new Map(sources.map((target) => [target.hostKey, target]))
      for (const key of rows.keys()) {
        if (!targets.has(key)) {
          rows.delete(key)
        }
      }
      for (const target of sources) {
        update(target)
        const key = target.hostKey
        if (pending.has(key) || !needsMentionRead(target, feed)) {
          continue
        }
        pending.add(key)
        void loadMentionHost(target, feed, wanted)
          .catch(() => false)
          .then((loaded) => {
            if (!wanted()) {
              return
            }
            pending.delete(key)
            const latest = targets.get(key)
            if (!loaded || !latest) {
              rows.delete(key)
              publish()
            } else if (update(latest)) {
              batch.noteArrival(pending.size)
            }
            if (!pending.size) {
              batch.drain()
            }
          })
      }
      publish()
    }

    function subscribePeers() {
      if (!rpc) {
        return
      }
      const ids = new Set(rpc.getAllClients().map((peer) => peer.hostId))
      for (const [id, unsubscribe] of subscriptions) {
        if (!ids.has(id)) {
          unsubscribe()
          subscriptions.delete(id)
        }
      }
      for (const id of ids) {
        if (!subscriptions.has(id)) {
          subscriptions.set(id, rpc.subscribeHostState(id, refresh))
        }
      }
    }

    function refresh() {
      if (disposed || !client || !hostKey || !pairedHostId || !reader) {
        return
      }
      const current = ++generation
      const wanted = () => !disposed && current === generation
      batch.reset()
      pending.clear()
      subscribePeers()
      void discoverMentionHosts({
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
        publish: (sources) => reconcile(sources, wanted)
      }).catch(() => reconcile([], wanted))
    }

    const unsubscribeBots = subscribeHostBots((key) => {
      if (!key) {
        refresh()
        return
      }
      const target = targets.get(key)
      if (target && !pending.has(key) && update(target)) {
        publish()
      }
    })
    const unsubscribeHosts = rpc?.subscribeAllHosts(refresh)
    const unsubscribeCatalog = subscribeHostListLoadRevision(refresh)
    const unsubscribeFeed = feed?.subscribe(
      refresh,
      capabilities.includes(MOBILE_RELAY_HOSTS_CHANGED_EVENT_RUNTIME_CAPABILITY)
    )
    const unsubscribeDesktop = !rpc ? desktop?.onStateChange(refresh) : undefined
    refresh()
    return () => {
      disposed = true
      batch.reset()
      unsubscribeBots()
      unsubscribeHosts?.()
      unsubscribeCatalog()
      unsubscribeFeed?.()
      unsubscribeDesktop?.()
      subscriptions.forEach((unsubscribe) => unsubscribe())
    }
  }, [
    open,
    scope,
    client,
    desktop,
    hostKey,
    pairedHostId,
    activeEnvId,
    activeInstallId,
    rpc,
    relay,
    capabilities,
    t
  ])

  return scope && published?.scope === scope ? published.bots : noBots
}
