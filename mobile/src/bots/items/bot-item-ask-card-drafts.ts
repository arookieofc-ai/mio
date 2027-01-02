import { useEffect } from 'react'
import {
  botItemHostWaitingAsk,
  botItemQuestionPairing
} from '../../../../src/shared/bots/bot-item-question-answers'
import {
  BOT_ITEM_OPEN_STATUSES,
  isOpenBotItemStatus,
  parseBotItemEventId,
  type BotItem,
  type BotItemEvent,
  type BotItemStatus
} from '../../../../src/shared/bots/bot-items'
import {
  botItemReplyTargetKey,
  sessionBotItemReplyTargets
} from '../../../../src/shared/bots/bot-item-reply-target'
import type { MobileNativeChatAskDraft } from '../../session/native-chat/input/prompts/use-mobile-native-chat-ask-answers'

// Each item's unsent answer card, for this app session: leaving the item and opening it again shows
// the picks and typed words as they were. One per item, for the ask it answers: it goes when the
// host's read names a newer ask or the item closes, and a newer ask's card takes its place.
// An open item page reads the host for its own card; the bot's item list reads every item's state,
// so a card whose item closed elsewhere after you left it goes with the next list read. No count
// cap: a card can only drop on the host's word, so an open item's unsent words are never lost, and
// what stays is one card per item still open when last read.
// Unfiltered first-page list reads also retire off-page cards absent from the complete open set,
// plus replaced Needs you cards with no unsent words to rescue; open non-Needs-you items stay.
// Each is one entry per item ever typed into (about 1 KiB), in memory for this app session only.
// The clock counts what the phone saw in order, not the host's: a slow page read that still shows
// the ask waiting re-stamps its card, so a list read asked before that can't drop it.
// Cards are held by the bot on its host, then by item, so a list read of a bot holding no card
// looks at none of its rows, however many cards other bots hold.
type Draft = {
  askId: string
  questions: Readonly<Record<string, MobileNativeChatAskDraft>>
  /** When the card was last saved or shown waiting, so a list read asked earlier can't drop it. */
  at: number
}
const drafts = new Map<string, Map<string, Draft>>()
/** Cards on an open item page, whose own read handles them as it drops them. */
const onPage = new Set<string>()
const absentCardsOnce = new Map<string, Set<string>>()
const latestCardReadSeq = new Map<string, number>()
let clock = 0
let listReadSeq = 0

function botCardsKey(hostKey: string, botId: string): string {
  return `${hostKey}\0${botId}`
}

/** The key of an item's card: the item on its host, as two hosts can hold the same ids. */
export function botItemAskCardKey(hostKey: string, botId: string, uid: string): string {
  return `${botCardsKey(hostKey, botId)}\0${uid}`
}

/** The bot's part and the item's uid of a `botItemAskCardKey` (a uid holds no NUL). */
function splitItemKey(itemKey: string): { bot: string; uid: string } {
  const at = itemKey.lastIndexOf('\0')
  return { bot: itemKey.slice(0, at), uid: itemKey.slice(at + 1) }
}

function findDraft(itemKey: string): Draft | undefined {
  const { bot, uid } = splitItemKey(itemKey)
  return drafts.get(bot)?.get(uid)
}

function dropDraft(itemKey: string): void {
  const { bot, uid } = splitItemKey(itemKey)
  clearAbsentOnRead(absentCardsOnce, bot, uid)
  const cards = drafts.get(bot)
  if (cards?.delete(uid) && cards.size === 0) {
    drafts.delete(bot)
    latestCardReadSeq.delete(bot)
  }
}

function unsentWords(draft: Draft): string {
  return Object.values(draft.questions)
    .map((question) => question.other.trim())
    .filter(Boolean)
    .join('\n')
}

/** Keeps an open item page's card out of off-page list retirement while mounted. */
export function useBotItemAskCardOnPage(itemKey: string): void {
  useEffect(() => {
    const { bot, uid } = splitItemKey(itemKey)
    clearAbsentOnRead(absentCardsOnce, bot, uid)
    onPage.add(itemKey)
    return () => {
      onPage.delete(itemKey)
    }
  }, [itemKey])
}

/** Taken before a list read is asked: cards saved after it are newer than what the read says. */
export function botItemAskCardDraftsClock(): number {
  return clock
}

/** Monotonic id taken before a list read is sent so late replies older than a newer read drop. */
export function nextBotItemListReadSeq(): number {
  return ++listReadSeq
}

/** Advances the shared read-order clock for sibling item draft stores. */
export function bumpBotItemDraftClock(): number {
  return ++clock
}

export function isBotItemAskCardOnPage(itemKey: string): boolean {
  return onPage.has(itemKey)
}

/** The card's answers for `askId` on the item `itemKey` names on its host. */
export function readBotItemAskCardDraft(
  itemKey: string,
  askId: string
): Readonly<Record<string, MobileNativeChatAskDraft>> | undefined {
  const draft = findDraft(itemKey)
  return draft?.askId === askId ? draft.questions : undefined
}

/** Keeps the whole card as it stands, so a line left untouched since a failed Send stays too. */
export function saveBotItemAskCardDraft(
  itemKey: string,
  askId: string,
  questions: Readonly<Record<string, MobileNativeChatAskDraft>>
): void {
  const kept = Object.fromEntries(
    Object.entries(questions).filter(([, { picks, other }]) => picks.length > 0 || other)
  )
  if (Object.keys(kept).length === 0) {
    dropDraft(itemKey)
    return
  }
  const { bot, uid } = splitItemKey(itemKey)
  clearAbsentOnRead(absentCardsOnce, bot, uid)
  let cards = drafts.get(bot)
  if (!cards) {
    cards = new Map()
    drafts.set(bot, cards)
  }
  cards.set(uid, { askId, questions: kept, at: ++clock })
}

/** Drops the item's card once the host's read shows its ask over: the item closed, the read names
 *  a newer ask, or it names none and the loaded events hold the ask with no line still waiting.
 *  An ask whose event isn't loaded yet (older history still reading) keeps its card, and so does
 *  one newer than the ask an older item read still names (a read split across two moments). */
export function retireBotItemAskCardDraft(
  itemKey: string,
  item: BotItem,
  events: readonly BotItemEvent[]
): void {
  const draft = findDraft(itemKey)
  if (!draft) {
    return
  }
  const named = botItemHostWaitingAsk(item)
  const over =
    item.status === 'done' ||
    item.status === 'canceled' ||
    (named !== null
      ? (parseBotItemEventId(named) ?? 0) > (parseBotItemEventId(draft.askId) ?? 0)
      : botItemQuestionPairing(item, events).questions.get(draft.askId)?.waiting === false)
  if (over) {
    dropDraft(itemKey)
  } else {
    // Still waiting, on a page open now: a list read asked before this one can't drop it.
    draft.at = ++clock
  }
}

export type ListedBotItem = Pick<BotItem, 'uid' | 'status'> & Partial<Pick<BotItem, 'question'>>

type BotItemListRetireReason = 'closed' | 'absent' | 'replaced' | null

/** Ignores list replies older than the newest sequence already applied for `bot`. */
export function acceptBotItemListReadSeq(
  latestReadSeq: Map<string, number>,
  bot: string,
  readSeq?: number
): boolean {
  if (readSeq === undefined) {
    return true
  }
  const latest = latestReadSeq.get(bot)
  if (latest !== undefined && readSeq <= latest) {
    return false
  }
  latestReadSeq.set(bot, readSeq)
  return true
}

/** Tracks keys missing from one `openComplete` read; returns true on the 2nd consecutive miss. */
export function confirmAbsentOnRead(
  absentOnce: Map<string, Set<string>>,
  bot: string,
  key: string
): boolean {
  const seen = absentOnce.get(bot)
  if (seen?.delete(key)) {
    if (seen.size === 0) {
      absentOnce.delete(bot)
    }
    return true
  }
  const next = seen ?? new Set<string>()
  next.add(key)
  absentOnce.set(bot, next)
  return false
}

export function clearAbsentOnRead(
  absentOnce: Map<string, Set<string>>,
  bot: string,
  key?: string
): void {
  if (key === undefined) {
    absentOnce.delete(bot)
    return
  }
  const seen = absentOnce.get(bot)
  if (seen?.delete(key) && seen.size === 0) {
    absentOnce.delete(bot)
  }
}

/** Classifies an item's ask from one list read; pass `counts` only on unscoped first pages. */
export function botItemListRetirer(
  items: readonly ListedBotItem[],
  counts?: Partial<Record<BotItemStatus, number>>
): {
  openComplete: boolean
  classify: (uid: string, askId: string) => BotItemListRetireReason
} {
  const byUid = new Map<string, ListedBotItem>()
  for (const item of items) {
    byUid.set(item.uid, item)
  }
  // Empty `{}` can be BotItemsListReadSchema's `.catch({})` fallback; fail closed unless non-empty.
  const validCounts =
    counts !== undefined &&
    Object.keys(counts).length > 0 &&
    Object.values(counts).every(
      (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0
    )
  let returnedOpen = 0
  if (validCounts) {
    for (const item of byUid.values()) {
      if (isOpenBotItemStatus(item.status)) {
        returnedOpen += 1
      }
    }
  }
  const openComplete =
    validCounts &&
    returnedOpen ===
      BOT_ITEM_OPEN_STATUSES.reduce((total, status) => total + (counts[status] ?? 0), 0)
  return {
    openComplete,
    classify: (uid, askId) => {
      const item = byUid.get(uid)
      if (!item) {
        return openComplete ? 'absent' : null
      }
      if (item.status === 'done' || item.status === 'canceled') {
        return 'closed'
      }
      const question = item.status === 'needs_you' ? item.question : null
      if (!question || !question.decisions?.length) {
        return null
      }
      const nextId = parseBotItemEventId(question.eventId)
      const draftId = parseBotItemEventId(askId)
      return nextId !== null && draftId !== null && nextId > draftId ? 'replaced' : null
    }
  }
}

/** Retires off-page cards closed, absent across two open reads, or replaced without words. */
export function retireClosedBotItemAskCardDrafts(
  hostKey: string,
  botId: string,
  items: readonly ListedBotItem[],
  askedAt: number,
  counts?: Partial<Record<BotItemStatus, number>>,
  readSeq?: number
): void {
  const bot = botCardsKey(hostKey, botId)
  const cards = drafts.get(bot)
  if (!cards) {
    clearAbsentOnRead(absentCardsOnce, bot)
    latestCardReadSeq.delete(bot)
    return
  }
  if (!acceptBotItemListReadSeq(latestCardReadSeq, bot, readSeq)) {
    return
  }
  const { openComplete, classify } = botItemListRetirer(items, counts)
  if (!openComplete) {
    clearAbsentOnRead(absentCardsOnce, bot)
  }
  for (const [uid, draft] of cards) {
    const itemKey = botItemAskCardKey(hostKey, botId, uid)
    if (draft.at > askedAt || onPage.has(itemKey)) {
      clearAbsentOnRead(absentCardsOnce, bot, uid)
      continue
    }
    const reason = classify(uid, draft.askId)
    if (reason === 'absent') {
      if (confirmAbsentOnRead(absentCardsOnce, bot, uid)) {
        dropDraft(itemKey)
        sessionBotItemReplyTargets.write(botItemReplyTargetKey(itemKey), '')
      }
      continue
    }
    clearAbsentOnRead(absentCardsOnce, bot, uid)
    if (reason === 'closed' || (reason === 'replaced' && unsentWords(draft) === '')) {
      dropDraft(itemKey)
      if (reason === 'closed') {
        sessionBotItemReplyTargets.write(botItemReplyTargetKey(itemKey), '')
      }
    }
  }
}
