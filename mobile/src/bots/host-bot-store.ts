import { createListenerSubscription } from '../../../src/shared/events/listener-set'
import { useSyncExternalStore } from 'react'
import {
  createSameHostBotIndexCache,
  type SameHostBotIndex
} from '../../../src/shared/agent-session/view/messages/agent-message-sender-bot'
import type { BotRowStatus } from '../../../src/shared/bots/bot-row-status'
import type { ConnectorCloudStatus } from '../../../src/shared/bots/connector-cloud-status'
import type { PhoneBot } from './host-bots-operations'

// Every screen reads a host's bots from here, so the list, a link and a bot's sheet show one answer.
type HostBotsEntry = {
  bots: readonly PhoneBot[]
  hideBotCreated: boolean
  /** The status the host list rolled up for each bot, which its header shows too. */
  statusByBotId: ReadonlyMap<string, BotRowStatus>
  /** Each bot's Needs you items that aren't stale, by bot id; empty from an older host. */
  needsYou: Readonly<Record<string, number>>
  /** This host's Mio Cloud link. A list that omits it clears a status kept from an older read. */
  connectorStatus?: ConnectorCloudStatus
  /** Its Mio Cloud answers an event in that event's thread; false from an older host. */
  threadReplies: boolean
}

type HostBotIndex = SameHostBotIndex<PhoneBot>
type BotAvatarReference = Pick<PhoneBot, 'name' | 'avatar'>

const entries = new Map<string, HostBotsEntry>()
// The listing key each published bot object came from, so its upload reads only from that host.
const botHostKeys = new WeakMap<BotAvatarReference, string>()
const indexForBots = createSameHostBotIndexCache<PhoneBot>()
const listeners = new Set<() => void>()
const botsListeners = new Set<() => void>()

function notify(): void {
  listeners.forEach((listener) => listener())
}

function notifyBots(): void {
  notify()
  botsListeners.forEach((listener) => listener())
}

const subscribe = createListenerSubscription(listeners)
const subscribeBots = createListenerSubscription(botsListeners)

/** Subscribes only to bot catalog edits, skipping status ticks. */
export function subscribeHostBots(listener: () => void): () => void {
  return subscribeBots(listener)
}

export function publishHostBots(
  key: string,
  read: Pick<HostBotsEntry, 'bots' | 'hideBotCreated'> &
    Partial<Pick<HostBotsEntry, 'needsYou' | 'connectorStatus' | 'threadReplies'>>
): void {
  const { bots, hideBotCreated, needsYou = {}, connectorStatus, threadReplies = false } = read
  for (const bot of bots) {
    botHostKeys.set(bot, key)
  }
  entries.set(key, {
    bots,
    hideBotCreated,
    needsYou,
    connectorStatus,
    threadReplies,
    statusByBotId: entries.get(key)?.statusByBotId ?? new Map()
  })
  notifyBots()
}

/** Takes a host's reply to an edit, so every screen shows it before the next read. */
export function publishHostBot(key: string, bot: PhoneBot): void {
  const entry = entries.get(key)
  if (!entry) {
    return
  }
  botHostKeys.set(bot, key)
  entries.set(key, {
    ...entry,
    bots: entry.bots.map((current) => (current.id === bot.id ? bot : current))
  })
  notifyBots()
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
}

/** The listing key this exact bot object was published under; copies have none. */
export function hostKeyOfBot(bot: BotAvatarReference): string | undefined {
  return botHostKeys.get(bot)
}

/** Cached O(1) bot lookup maps for one host's current bot array. */
export function readHostBotIndex(key: string): HostBotIndex | null {
  const bots = entries.get(key)?.bots
  return bots ? indexForBots(bots) : null
}

export function useHostBotsEntry(key: string | null): HostBotsEntry | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? (entries.get(key) ?? null) : null),
    () => null
  )
}

function botById(botId: string): PhoneBot | null {
  for (const entry of entries.values()) {
    const bot = entry.bots.find((candidate) => candidate.id === botId)
    if (bot) {
      return bot
    }
  }
  return null
}

/** A bot by id from whichever host listed it; null until a list holding it has been read. */
export function useHostBotById(botId: string): PhoneBot | null {
  return useSyncExternalStore(
    subscribe,
    () => botById(botId),
    () => null
  )
}

const NO_BOTS: readonly PhoneBot[] = []

function botsListing(botId: string): readonly PhoneBot[] {
  for (const entry of entries.values()) {
    if (entry.bots.some((candidate) => candidate.id === botId)) {
      return entry.bots
    }
  }
  return NO_BOTS
}

/** Every bot on the computer that lists this one; empty until a list holding it has been read. */
export function useHostBotsListing(botId: string): readonly PhoneBot[] {
  return useSyncExternalStore(
    subscribe,
    () => botsListing(botId),
    () => NO_BOTS
  )
}

function statusOf(botId: string): BotRowStatus | null {
  for (const entry of entries.values()) {
    const status = entry.statusByBotId.get(botId)
    if (status) {
      return status
    }
  }
  return null
}

/** A bot's rolled-up row status from whichever host listed it; null until a list has drawn it. */
export function useHostBotStatus(botId: string): BotRowStatus | null {
  return useSyncExternalStore(
    subscribe,
    () => statusOf(botId),
    () => null
  )
}
