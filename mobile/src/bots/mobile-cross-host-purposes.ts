import { botHostKey } from '../../../src/shared/bots/bot-host-key'
import { botTemplateText } from '../../../src/shared/bots/bot-template-text'
import { LOCAL_EXECUTION_HOST_ID } from '../../../src/shared/execution-host/execution-host'
import type { Translate } from '../i18n/mobile-i18n'
import type { MentionBot } from '../session/native-chat/composer/menus/use-mobile-native-chat-mention-bots'
import type { RelayHostsFeed } from '../worktree/execution-hosts/relay-hosts-feed'
import { mobileBotAvatarSource } from './host-bot-row-facts'
import {
  cancelPendingHostBotsEviction,
  evictUnwatchedHostBots,
  listedHostBotsMeta,
  listedHostBotsUpdatedAt,
  readListedHostBotsForSource
} from './host-bot-store'
import type { PhoneBot } from './host-bots-operations'
import { botListEpoch, botListSource, botRelayFeeds, readHostBots } from './host-bots-read'
import { mobilePairedServerHostStore, type HostTarget } from './paired-server-host-query'
import { mobileMentionReadLimiter, readHostBotPurposesRaw } from './use-bot-purposes'

type Purposes = ReadonlyMap<string, string>
type Feed = RelayHostsFeed | null
type Listing = {
  bots: readonly PhoneBot[]
  installationId: string
  source: number
  epoch: string
}
type SavedPurposes = Omit<Listing, 'bots'> & {
  purposes: Purposes
  updatedAt: number
}

const emptyPurposes: Purposes = new Map()
const savedPurposes = new Map<string, SavedPurposes>()
const readers = new Set<Set<string>>()
const remoteKeys = new Set<string>()

function pruneHosts(): void {
  const keep = new Set<string>()
  for (const keys of readers) {
    for (const key of keys) {
      keep.add(key)
    }
  }
  mobilePairedServerHostStore.prune(keep)
  for (const key of remoteKeys) {
    if (!keep.has(key)) {
      remoteKeys.delete(key)
      savedPurposes.delete(key)
      evictUnwatchedHostBots(key)
    }
  }
}

// Keep a shared peer's listing until the last composer and any host screens release it.
export function retainMentionHosts() {
  const keys = new Set<string>()
  readers.add(keys)
  function retain(hostKeys: Iterable<string>) {
    for (const key of hostKeys) {
      keys.add(key)
      if (cancelPendingHostBotsEviction(key)) {
        remoteKeys.add(key)
      }
    }
  }
  return {
    retain,
    replace(hostKeys: Iterable<string>) {
      keys.clear()
      retain(hostKeys)
      pruneHosts()
    },
    release() {
      readers.delete(keys)
      pruneHosts()
    }
  }
}

function fresh(updatedAt: number | null) {
  return updatedAt !== null && Date.now() - updatedAt < 60_000
}

function verifiedListing(target: HostTarget, feed: Feed): Listing | undefined {
  const { hostKey, rpcClient, exec, offline } = target
  const source = botListSource(rpcClient)
  const epoch = botListEpoch(rpcClient, exec, feed)
  const meta = listedHostBotsMeta(hostKey)
  if (!meta?.installationId || meta.source !== source || !meta.epoch) {
    return
  }
  if (target.installationId && meta.installationId !== target.installationId) {
    return
  }
  if (offline ? !target.installationId : meta.epoch !== epoch) {
    return
  }
  const installationId = meta.installationId
  const bots = readListedHostBotsForSource(hostKey, source, installationId)
  if (bots) {
    return { bots, source, installationId, epoch: meta.epoch }
  }
}

function cachedPurposes(target: HostTarget, listing: Listing): Purposes | undefined {
  if (!listing.bots.length) {
    return emptyPurposes
  }
  const saved = savedPurposes.get(target.hostKey)
  if (saved?.installationId !== listing.installationId || saved.source !== listing.source) {
    return
  }
  if (target.offline || (saved.epoch === listing.epoch && fresh(saved.updatedAt))) {
    return saved.purposes
  }
}

export type MentionHostRows = Listing & {
  target: HostTarget
  purposes: Purposes
  rows: readonly MentionBot[]
}

export function cachedMentionRows(
  target: HostTarget,
  feed: Feed,
  t: Translate,
  previous?: MentionHostRows
): MentionHostRows | undefined {
  const listing = verifiedListing(target, feed)
  if (!listing) {
    return
  }
  const purposes = cachedPurposes(target, listing) ?? emptyPurposes
  if (
    previous?.bots === listing.bots &&
    previous.purposes === purposes &&
    previous.target === target &&
    previous.epoch === listing.epoch
  ) {
    return previous
  }
  const { hostKey, server, client, hostLabel, offline } = target
  const rows = listing.bots.map((bot): MentionBot => {
    const purpose = purposes.get(bot.id)
    return {
      key: botHostKey(hostKey, bot.id),
      id: bot.id,
      name: bot.name,
      paused: bot.paused,
      avatar: mobileBotAvatarSource(bot),
      own: false,
      ...(purpose ? { purpose: botTemplateText(purpose, t) } : {}),
      server,
      client,
      hostLabel,
      hostOffline: offline
    }
  })
  return { ...listing, target, purposes, rows }
}

export function needsMentionRead(target: HostTarget, feed: Feed): boolean {
  if (target.offline) {
    return false
  }
  const listing = verifiedListing(target, feed)
  return (
    !listing ||
    !fresh(listedHostBotsUpdatedAt(target.hostKey)) ||
    cachedPurposes(target, listing) === undefined
  )
}

export async function loadMentionHost(target: HostTarget, feed: Feed, wanted: () => boolean) {
  const { hostKey, rpcClient, exec } = target
  if (feed && exec !== LOCAL_EXECUTION_HOST_ID) {
    botRelayFeeds.set(rpcClient, feed)
  }
  const epoch = botListEpoch(rpcClient, exec, feed)
  const current = () => wanted() && epoch === botListEpoch(rpcClient, exec, feed)
  return mobileMentionReadLimiter.run(
    async () => {
      remoteKeys.add(hostKey)
      cancelPendingHostBotsEviction(hostKey)
      if (!verifiedListing(target, feed) || !fresh(listedHostBotsUpdatedAt(hostKey))) {
        const result = await readHostBots(rpcClient, hostKey, undefined, current)
        if (!current() || result.kind !== 'bots') {
          return false
        }
      }
      const listing = verifiedListing(target, feed)
      if (!listing) {
        return false
      }
      if (!cachedPurposes(target, listing)) {
        const purposes = await readHostBotPurposesRaw(rpcClient).catch(() => null)
        if (
          current() &&
          purposes &&
          verifiedListing(target, feed)?.installationId === listing.installationId
        ) {
          const { source, installationId } = listing
          savedPurposes.set(hostKey, {
            purposes,
            source,
            installationId,
            epoch,
            updatedAt: Date.now()
          })
        }
      }
      return current()
    },
    { wanted: current }
  )
}
