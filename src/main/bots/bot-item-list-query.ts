import type { BotItemLinkKind, BotItemStatus } from '../../shared/bots/bot-items'

export type BotItemListQuery = {
  botId: string
  statuses: readonly BotItemStatus[]
  /** Only these chats' items, counts included. */
  chatIds?: readonly string[]
  /** Only items linking this: `item list --link`. */
  link?: { kind: BotItemLinkKind; ref: string }
  /** Only these items; the counts stay the whole scope's. */
  uids?: readonly string[]
  limit: number
  /** The last row of the previous page. */
  cursor?: { at: number; number: number }
  /** Also read each listed item's newest status event. */
  withStatusEvents?: boolean
}
