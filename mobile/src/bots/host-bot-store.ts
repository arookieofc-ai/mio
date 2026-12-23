import { useCallback, useSyncExternalStore } from 'react'
import type { BotRowStatus } from '../../../src/shared/bots/bot-row-status'
import type { PhoneBot } from './host-bots-operations'
import type { HostBotsEntry } from './host-bot-store-types'
import * as state from './host-bot-store-state'

export type { HostBotsEntry, PendingHostBotRead } from './host-bot-store-types'
export {
  BOT_PURPOSES_FAMILY,
  cancelPendingHostBotsEviction,
  evictUnwatchedHostBots,
  getHostBotsVersion,
  hostKeyOfBot,
  listedHostBotsEpoch,
  listedHostBotsMeta,
  listedHostBotsUpdatedAt,
  pendingHostBotReads,
  publishHostBot,
  publishHostBotStatuses,
  publishHostBots,
  readHostBotById,
  readHostBotIndex,
  readListedHostBots,
  readListedHostBotsForSource,
  subscribeHostBots
} from './host-bot-store-state'

function useStoreSubscription(key: string | null, subscribe: (listener: () => void) => () => void) {
  return useCallback(
    (listener: () => void) =>
      key === null ? state.subscribeToNothing() : state.watchHostBots(key, subscribe, listener),
    [key, subscribe]
  )
}

export function forgetHostBots(pairedHostId: string): void {
  state.forgetHostBots(pairedHostId)
}

export function useListedHostBots(
  key: string | null,
  source?: number
): readonly PhoneBot[] | undefined {
  return useSyncExternalStore(
    useStoreSubscription(key, state.subscribeHostBots),
    () => (key === null ? undefined : state.readListedHostBotsForSource(key, source)),
    () => undefined
  )
}

export function useAllListedHostBots(enabled: boolean): ReadonlyMap<string, readonly PhoneBot[]> {
  return useSyncExternalStore(
    enabled ? state.subAllBots : state.subscribeToNothing,
    enabled ? state.allListedHostBots : () => state.emptyHostBotsCatalog,
    () => state.emptyHostBotsCatalog
  )
}

export function useHostBotsEntry(key: string | null): HostBotsEntry | null {
  return useSyncExternalStore(
    useStoreSubscription(key, state.subscribe),
    () => (key ? state.readHostBotsEntry(key) : null),
    () => null
  )
}

/** A bot by id from whichever host listed it; null until a list holding it has been read. */
export function useHostBotById(botId: string): PhoneBot | null {
  return useSyncExternalStore(
    state.subscribe,
    () => state.findHostBotById(botId),
    () => null
  )
}

const NO_BOTS: readonly PhoneBot[] = []

/** Every bot on the computer that lists this one; empty until a list holding it has been read. */
export function useHostBotsListing(botId: string): readonly PhoneBot[] {
  return useSyncExternalStore(
    state.subscribe,
    () => state.findHostBotsListing(botId),
    () => NO_BOTS
  )
}

/** A bot's rolled-up row status from whichever host listed it; null until a list has drawn it. */
export function useHostBotStatus(botId: string): BotRowStatus | null
export function useHostBotStatus(hostKey: string | null, botId: string): BotRowStatus | null
export function useHostBotStatus(first: string | null, second?: string): BotRowStatus | null {
  const [botId, hostKey] = second === undefined ? [first ?? '', undefined] : [second, first]
  const subscribeStatus = useCallback(
    (onStoreChange: () => void) => {
      if (hostKey === null) {
        return state.subscribeToNothing()
      }
      const listener = (changedKey?: string) => {
        if (changedKey === undefined || hostKey === undefined || changedKey === hostKey) {
          onStoreChange()
        }
      }
      const listeners = state.readStatusListeners()
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    [hostKey]
  )
  return useSyncExternalStore(
    subscribeStatus,
    () => state.readHostBotStatus(botId, hostKey),
    () => null
  )
}
