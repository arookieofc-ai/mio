import type { QueryClient } from '@tanstack/react-query'
import { createListenerSubscription } from '../../../src/shared/events/listener-set'
import {
  createSameHostBotIndexCache,
  type SameHostBotIndex
} from '../../../src/shared/agent-session/view/messages/agent-message-sender-bot'
import type { BotRowStatus } from '../../../src/shared/bots/bot-row-status'
import { LOCAL_EXECUTION_HOST_ID } from '../../../src/shared/execution-host/execution-host'
import type { PhoneBot } from './host-bots-operations'
import type { HostBotsEntry, PendingHostBotRead } from './host-bot-store-types'

type BotAvatarReference = Pick<PhoneBot, 'name' | 'avatar'>
type HostBotIndex = SameHostBotIndex<PhoneBot>

export const pendingHostBotReads = new Map<string, PendingHostBotRead>()

const entries = new Map<string, HostBotsEntry>()
const botHostKeys = new WeakMap<BotAvatarReference, string>()
const indexForBots = createSameHostBotIndexCache<PhoneBot>()
const byIdForBots = new WeakMap<readonly PhoneBot[], ReadonlyMap<string, PhoneBot>>()
const listeners = new Set<() => void>()
const botsListeners = new Set<(changedKey?: string) => void>()
const statusListeners = new Set<(changedKey?: string) => void>()

function notify(): void {
  listeners.forEach((listener) => listener())
}

let botsVersion = 0

function notifyBots(changedKey?: string): void {
  botsVersion += 1
  notify()
  botsListeners.forEach((listener) => listener(changedKey))
}

const subscribe = createListenerSubscription(listeners)
const subscribeToNothing = () => () => {}
const keyWatchers = new Map<string, number>()
const pendingEvict = new Set<string>()
let allWatchers = 0
function flushPending(key: string): void {
  if (pendingEvict.has(key)) {
    evictUnwatchedHostBots(key)
  }
}

export function watchHostBots(
  key: string,
  subscribeToStore: (listener: () => void) => () => void,
  listener: () => void
): () => void {
  keyWatchers.set(key, (keyWatchers.get(key) ?? 0) + 1)
  const unsubscribe = subscribeToStore(listener)
  let watching = true
  return () => {
    if (!watching) {
      return
    }
    watching = false
    unsubscribe()
    const remaining = (keyWatchers.get(key) ?? 1) - 1
    if (remaining > 0) {
      keyWatchers.set(key, remaining)
    } else {
      keyWatchers.delete(key)
      flushPending(key)
    }
  }
}

export function subAllBots(listener: () => void): () => void {
  allWatchers++
  const unsubscribe = subscribeHostBots(listener)
  let watching = true
  return () => {
    if (!watching) {
      return
    }
    watching = false
    unsubscribe()
    if (--allWatchers === 0) {
      pendingEvict.forEach(flushPending)
    }
  }
}

export { subscribe, subscribeToNothing }

export const cancelPendingHostBotsEviction = (key: string): boolean => pendingEvict.delete(key)

export function evictUnwatchedHostBots(key: string): boolean {
  if (allWatchers > 0 || keyWatchers.has(key)) {
    if (entries.has(key)) {
      pendingEvict.add(key)
    }
    return false
  }
  pendingEvict.delete(key)
  if (!entries.delete(key)) {
    return false
  }
  notifyBots(key)
  return true
}

const emptyCatalog: ReadonlyMap<string, readonly PhoneBot[]> = new Map()
let snapshotVersion = 0
let snapshot = emptyCatalog

export function forgetHostBots(pairedHostId: string): void {
  const prefix = `${pairedHostId}\n`
  const before = entries.size
  // Drop pending owners too, so a late list can't restore the removed host.
  for (const store of [pendingHostBotReads, entries]) {
    for (const key of store.keys()) {
      if (key === pairedHostId || key.startsWith(prefix)) {
        pendingEvict.delete(key)
        store.delete(key)
      }
    }
  }
  if (entries.size !== before) {
    snapshot = emptyCatalog
    notifyBots()
    statusListeners.forEach((listener) => listener())
  }
}

export function allListedHostBots(): ReadonlyMap<string, readonly PhoneBot[]> {
  if (snapshotVersion !== botsVersion) {
    const next = new Map<string, readonly PhoneBot[]>()
    for (const [key, entry] of entries) {
      next.set(key, entry.bots)
    }
    snapshot = next
    snapshotVersion = botsVersion
  }
  return snapshot
}

export const emptyHostBotsCatalog = emptyCatalog

export function readListedHostBotsForSource(
  key: string,
  source?: number,
  installationId?: string | null
): readonly PhoneBot[] | undefined {
  const entry = entries.get(key)
  if (!entry || (source !== undefined && entry.source !== undefined && source !== entry.source)) {
    return undefined
  }
  const peerMismatch =
    installationId !== undefined &&
    (entry.source === undefined ||
      (source !== undefined && entry.source !== source) ||
      !installationId ||
      !entry.installationId ||
      entry.installationId !== installationId)
  return peerMismatch ? undefined : entry.bots
}

export function listedHostBotsUpdatedAt(key: string): number | null {
  return entries.get(key)?.listedUpdatedAt ?? null
}

export const listedHostBotsEpoch = (key: string): string | undefined => entries.get(key)?.epoch

export const listedHostBotsMeta = (
  key: string
): Pick<HostBotsEntry, 'source' | 'installationId' | 'epoch'> | undefined => entries.get(key)

/** Subscribes only to bot catalog edits, skipping status ticks. */
export function subscribeHostBots(
  listener: (changedKey?: string) => void,
  key?: string
): () => void {
  if (key !== undefined) {
    return watchHostBots(key, subscribeHostBots, listener)
  }
  botsListeners.add(listener)
  return () => {
    botsListeners.delete(listener)
  }
}

export const getHostBotsVersion = (): number => botsVersion

export function publishHostBots(
  key: string,
  read: Pick<HostBotsEntry, 'bots' | 'hideBotCreated'> &
    Partial<Pick<HostBotsEntry, 'needsYou' | 'connectorStatus' | 'threadReplies'>>,
  source?: number,
  installationId?: string | null,
  epoch?: string
): void {
  pendingEvict.delete(key)
  const { bots, hideBotCreated, needsYou = {}, connectorStatus, threadReplies = false } = read
  for (const bot of bots) {
    botHostKeys.set(bot, key)
  }
  entries.set(key, {
    listedUpdatedAt: Date.now(),
    source,
    installationId,
    epoch,
    bots,
    hideBotCreated,
    needsYou,
    connectorStatus,
    threadReplies,
    statusByBotId: entries.get(key)?.statusByBotId ?? new Map()
  })
  notifyBots(key)
}

export const BOT_PURPOSES_FAMILY = 'bots.purposes'

/** Takes a host's reply to an edit, so every screen shows it before the next read. */
export function publishHostBot(key: string, bot: PhoneBot, queryClient?: QueryClient): void {
  if (queryClient) {
    const [hostId, exec = LOCAL_EXECUTION_HOST_ID] = key.split('\n')
    const filter = { queryKey: ['mio', hostId, BOT_PURPOSES_FAMILY, { exec }] }
    // A first read in flight would otherwise absorb the invalidation and publish pre-edit purposes.
    void queryClient.cancelQueries(filter)
    void queryClient.invalidateQueries(filter)
  }
  const entry = entries.get(key)
  if (!entry) {
    return
  }
  botHostKeys.set(bot, key)
  entries.set(key, {
    ...entry,
    bots: entry.bots.map((current) => (current.id === bot.id ? bot : current))
  })
  notifyBots(key)
}

export function publishHostBotStatuses(
  key: string,
  statusByBotId: ReadonlyMap<string, BotRowStatus>
): void {
  const entry = entries.get(key)
  const previous = entry?.statusByBotId
  if (
    !entry ||
    (previous?.size === statusByBotId.size &&
      [...statusByBotId].every(([botId, status]) => previous.get(botId) === status))
  ) {
    return
  }
  entries.set(key, { ...entry, statusByBotId })
  notify()
  statusListeners.forEach((listener) => listener(key))
}

/** The listing key this exact bot object was published under; copies have none. */
export function hostKeyOfBot(bot: BotAvatarReference): string | undefined {
  return botHostKeys.get(bot)
}

export function readHostBotsEntry(key: string): HostBotsEntry | null {
  return entries.get(key) ?? null
}

export function findHostBotById(botId: string): PhoneBot | null {
  for (const entry of entries.values()) {
    const bot = entry.bots.find((candidate) => candidate.id === botId)
    if (bot) {
      return bot
    }
  }
  return null
}

const NO_BOTS: readonly PhoneBot[] = []

export function findHostBotsListing(botId: string): readonly PhoneBot[] {
  for (const entry of entries.values()) {
    if (entry.bots.some((candidate) => candidate.id === botId)) {
      return entry.bots
    }
  }
  return NO_BOTS
}

export function readHostBotStatus(botId: string, hostKey?: string | null): BotRowStatus | null {
  if (hostKey !== undefined) {
    return hostKey === null ? null : (entries.get(hostKey)?.statusByBotId.get(botId) ?? null)
  }
  for (const entry of entries.values()) {
    const status = entry.statusByBotId.get(botId)
    if (status) {
      return status
    }
  }
  return null
}

export const readStatusListeners = (): Set<(changedKey?: string) => void> => statusListeners

/** A host's bots as last read, for a handler that needs them once rather than on each change. */
export function readListedHostBots(key: string): readonly PhoneBot[] {
  return entries.get(key)?.bots ?? []
}

/** Cached O(1) bot lookup maps for one host's current bot array. */
export function readHostBotIndex(key: string): HostBotIndex | null {
  const bots = entries.get(key)?.bots
  return bots ? indexForBots(bots) : null
}

/** O(1) lookup of one bot on a single host; null if that host hasn't listed it. */
export function readHostBotById(key: string, botId: string): PhoneBot | null {
  const bots = entries.get(key)?.bots
  if (!bots) {
    return null
  }
  let map = byIdForBots.get(bots)
  if (!map) {
    map = new Map(bots.map((bot) => [bot.id, bot]))
    byIdForBots.set(bots, map)
  }
  return map.get(botId) ?? null
}
