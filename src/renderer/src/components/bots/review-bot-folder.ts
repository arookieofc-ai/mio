// One folder review click opens one pending decision. Decisions are read on demand, here, only when
// a folder's count is clicked: the sidebar otherwise reads just the catalog counts.
import type { AppStateView } from '@/store/retained-views/app-state-view'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import { openBotGroupRoom } from '@/lib/bot-group-catalog'
import { botGroupRoomLabel } from '@/lib/bot-group-room-label'
import { readBotHostState, readBotItemsNeedingOwner } from '@/lib/bot-catalog-snapshot'
import { botItemActivityAt, isBotItemSnoozed } from '../../../../shared/bots/bot-items'
import type { BotItemsListRead } from '../../../../shared/bots/bot-item-schema'
import { botGroupStatus } from '../../../../shared/bots/bot-group-status'
import type { Bot } from '../../../../shared/bot-types'
import { mapWithConcurrency } from '../../../../shared/concurrency/map-with-concurrency'
import type { FolderReview } from './bot-folder-attention'
import { openBotFromSidebar, openBotHomePanelFromSidebar } from './BotRow'
import { openBotItem } from './items/bot-item-open'
import { readPublishedBotNeedsYou } from './bot-needs-you-published'

async function pendingItems(bot: Bot, signal: AbortSignal) {
  if (readBotHostState(bot.hostId) !== 'live' || !readBotItemsNeedingOwner(bot)) {
    return []
  }
  // Mio's host has no needsYouOnly list param: the summary first page is filtered here. Needs-you
  // rows lead the list, so a longer tail is Closed rows this read never asks for.
  const { items } = await callBotRpc<BotItemsListRead>(
    bot,
    'bots.items.owner.list',
    { botId: bot.id, summary: true },
    { signal }
  )
  signal.throwIfAborted()
  const now = Date.now()
  return items
    .filter((item) => item.status === 'needs_you' && !isBotItemSnoozed(item, now))
    .map((item) => ({ bot, uid: item.uid, at: botItemActivityAt(item, now) }))
}

type Decision = { key: string; open: () => Promise<boolean> }

export async function folderDecisions(
  { bots, permissions, rooms }: FolderReview,
  onOpened: () => void,
  view: AppStateView,
  signal: AbortSignal
): Promise<{ decisions: Decision[]; incomplete: boolean }> {
  const live = bots.filter((bot) => readBotHostState(bot.hostId) === 'live')
  const results = await mapWithConcurrency(live, 4, async (bot) => {
    signal.throwIfAborted()
    return pendingItems(bot, signal).catch(() => null)
  })
  signal.throwIfAborted()
  const items: Decision[] = results
    .flatMap((result) => result ?? [])
    .filter(({ bot }) => readBotHostState(bot.hostId) === 'live' && readBotItemsNeedingOwner(bot))
    .sort((a, b) => a.at - b.at)
    .map(({ bot, uid }) => ({
      key: JSON.stringify([botRefKey(bot), 'item', uid]),
      open: async () => {
        if (!openBotFromSidebar(bot, onOpened) || signal.aborted) {
          return false
        }
        openBotItem(bot, uid)
        return true
      }
    }))
  const panels: Decision[] = live.flatMap((bot, i) => {
    const key = botRefKey(bot)
    const itemCount = readBotItemsNeedingOwner(bot) ?? 0
    // Asks (access, connectors, paired servers, waiting chats) surface in the bot's Activity panel,
    // which leads with Needs you: it is the review target for everything that isn't an item.
    const beyondItems =
      (readPublishedBotNeedsYou(key) ?? 0) > itemCount ||
      permissions.has(key) ||
      (results[i] !== null && !results[i]?.length && itemCount > 0)
    return beyondItems
      ? [
          {
            key: JSON.stringify([key, 'panel']),
            open: async () => openBotHomePanelFromSidebar(bot, onOpened)
          }
        ]
      : []
  })
  const now = Date.now()
  const chats: Decision[] = rooms
    .filter(
      ({ group, members }) =>
        readBotHostState(group.hostId) === 'live' &&
        botGroupStatus({ members }, view.getState().agentStatusByPaneKey, now) === 'permission'
    )
    .map(({ group, threadId }) => ({
      key: JSON.stringify([botRefKey(group), 'room', threadId]),
      open: async () => {
        try {
          await openBotGroupRoom(group, threadId ?? group.id, botGroupRoomLabel(group, threadId))
          onOpened()
          return true
        } catch {
          return false
        }
      }
    }))
  const all: Decision[] = [...items, ...panels, ...chats]
  const decisions = [...new Map(all.map((d) => [d.key, d])).values()]
  const incomplete =
    live.length !== bots.length ||
    results.some((result, i) => result === null || readBotHostState(live[i]!.hostId) !== 'live') ||
    rooms.some(({ group }) => readBotHostState(group.hostId) !== 'live')
  return { decisions, incomplete }
}
