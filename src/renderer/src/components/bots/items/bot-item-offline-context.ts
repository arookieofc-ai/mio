import { createContext, useContext, useSyncExternalStore } from 'react'
import { subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { isBotHostDown, useBotHostOffline } from '@/lib/bot-host-views'
import type { BotRef } from '@/lib/bot-hosts'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import type { Bot } from '../../../../../shared/bot-types'

/** Whether the open item's host is offline, scoped to the item's view and portals. */
export const BotItemOfflineContext = createContext(false)

export function useBotItemOffline(): boolean {
  return useContext(BotItemOfflineContext)
}

/** True when either the item's live host or its enclosing pane/popover is offline. */
export function useBotItemHostOffline(hostId: Bot['hostId']): boolean {
  const itemOffline = useBotItemOffline()
  const hostOffline = useBotHostOffline(hostId)
  return itemOffline || hostOffline
}

type ItemOwner = BotRef | ((item: BotItem) => BotRef)

export function anyBotItemHostOffline(items: readonly BotItem[], owner: ItemOwner): boolean {
  return typeof owner === 'function'
    ? items.some((item) => isBotHostDown(owner(item).hostId))
    : isBotHostDown(owner.hostId)
}

export function useBotItemsOffline(
  items: readonly BotItem[] | undefined,
  owner?: ItemOwner
): boolean {
  const paneOffline = useBotItemOffline()
  const read = () => Boolean(items && owner && anyBotItemHostOffline(items, owner))
  const hostOffline = useSyncExternalStore(subscribeToBotChanges, read, read)
  return paneOffline || hostOffline
}
