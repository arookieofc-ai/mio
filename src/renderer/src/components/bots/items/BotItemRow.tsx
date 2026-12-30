// Hover or keyboard focus swaps the age for Done, Snooze, and Cancel on open items.
import { memo, useId } from 'react'
import { Check, Clock, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useMenuPointerExitClose } from '@/components/ui/menu-pointer-exit-close'
import { TextTooltip, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatShortTimeAgo } from '@/lib/time-format/short-time-ago'
import {
  botItemActivityAt,
  isBotItemLive,
  type BotItem
} from '../../../../../shared/bots/bot-items'
import type { Bot } from '../../../../../shared/bot-types'
import {
  botItemTitleSnippet,
  sameBotItemSearchMatch,
  type BotItemSearchMatch
} from '../../../../../shared/bots/bot-items-search'
import { structuralValuesEqual } from '../../../../../shared/collections/structural-value-equality'
import { BotRowHoverCard } from '../BotPanelRow'
import { BotSearchMarkedText } from '../BotSearchResultRow'
import { BotItemHoverCard } from './BotItemHoverCard'
import { useBotItemHostOffline } from './bot-item-offline-context'
import { BotItemNumberColumn } from './BotItemNumberColumn'
import { BotItemRowFace } from './BotItemRowFace'
import { BotItemStatusIcon } from './BotItemStatusIcon'
import { BOT_ITEM_ROW_ACTION_OVERLAY } from './bot-item-row-hover-actions'
import { BotItemSnoozeMenuItems, type BotItemSnoozing } from './BotItemSnooze'
import { formatBotItemSnoozeTime } from './bot-item-snooze-time'

type BotItemRowProps = {
  /** The bot owning the row; enables answering Needs you questions directly from its hover card. */
  bot: Bot
  item: BotItem
  stale: boolean
  /** In the Snoozed group: grey like Stale, its wake time where the age goes. */
  snoozed?: boolean
  snoozing: BotItemSnoozing
  unseen: boolean
  selected: boolean
  /** Some row is checked: every row shows its checkbox. */
  selecting: boolean
  now: number
  onSelect: (item: BotItem, selected: boolean, range: boolean) => void
  onAction: (item: BotItem, action: BotItemRowAction) => void
  /** Its bot, in a group's merged list. */
  face?: Bot | null
  /** Its chat's name, when the list shows chats beyond the one it is about. */
  place?: string | null
  /** In the Tab order: a long group keeps one row there and moves between rows with arrows. */
  tabbable?: boolean
  /** Announced as a list item itself; false when its window's slot is the item. */
  listItem?: boolean
  /** Highlight ranges while searching the Items list. */
  searchMatch?: BotItemSearchMatch
  /** First search match: quietly highlighted while the search field has focus, opened by Enter. */
  enterTarget?: boolean
}

// Whether an item has a live worker, worked out once per item object: the comparison and the render
// share it, so a fresh read walks each item's links once, as rendering it did.
const liveByItem = new WeakMap<BotItem, boolean>()
function itemLive(item: BotItem): boolean {
  let live = liveByItem.get(item)
  if (live === undefined) {
    live = isBotItemLive(item)
    liveByItem.set(item, live)
  }
  return live
}

type ItemFieldEqual = (a: BotItem, b: BotItem) => boolean
const skipped: ItemFieldEqual = () => true

/** How each field compares when the version is unchanged. Only the item's own write bumps the version,
 *  so its long texts (which the row never shows) skip; of its links the row shows only whether one is
 *  live; its question by its event; joined parts (names, chat) compare by value. Typed per field, so a new field
 *  needs a rule. */
const ITEM_FIELD_RULES: Record<keyof BotItem, ItemFieldEqual> = {
  uid: (a, b) => a.uid === b.uid,
  number: (a, b) => a.number === b.number,
  owner: (a, b) => structuralValuesEqual(a.owner, b.owner),
  title: (a, b) => a.title === b.title,
  description: skipped,
  descriptionSnippet: (a, b) => a.descriptionSnippet === b.descriptionSnippet,
  doneMeans: skipped,
  status: (a, b) => a.status === b.status,
  chat: (a, b) => structuralValuesEqual(a.chat, b.chat),
  madeBy: (a, b) => structuralValuesEqual(a.madeBy, b.madeBy),
  // A question is one item event, which never changes once written; a host on another release reads it
  // with other fields (ask, or gist and decisions).
  question: (a, b) =>
    a.question?.eventId === b.question?.eventId &&
    Object.keys(a.question ?? {}).join() === Object.keys(b.question ?? {}).join(),
  // Read by the item's own view; the row never shows it.
  waitingAsk: skipped,
  commentMail: skipped,
  closeNote: (a, b) => a.closeNote === b.closeNote,
  wait: (a, b) => a.wait?.text === b.wait?.text && a.wait?.at === b.wait?.at,
  links: (a, b) => itemLive(a) === itemLive(b),
  version: (a, b) => a.version === b.version,
  lastEventId: (a, b) => a.lastEventId === b.lastEventId,
  othersLastEventId: (a, b) => a.othersLastEventId === b.othersLastEventId,
  snoozedUntil: (a, b) => a.snoozedUntil === b.snoozedUntil,
  lastActivityAt: (a, b) => a.lastActivityAt === b.lastActivityAt,
  createdAt: (a, b) => a.createdAt === b.createdAt,
  updatedAt: (a, b) => a.updatedAt === b.updatedAt,
  closedAt: (a, b) => a.closedAt === b.closedAt
}
const ITEM_FIELD_EQUALS = Object.values(ITEM_FIELD_RULES)

/** Equal for the row: a fresh host read decodes every item anew. Constant work per item. */
function sameItem(a: BotItem, b: BotItem): boolean {
  if (a === b) {
    return true
  }
  if (a.version !== b.version || a.updatedAt !== b.updatedAt) {
    return false
  }
  return ITEM_FIELD_EQUALS.every((equal) => equal(a, b))
}

/** The item compares by value, as a fresh host read decodes it anew; every other prop by identity. */
function sameRowProps(prev: BotItemRowProps, next: BotItemRowProps): boolean {
  // The minute clock changes every row's age at once: that render needs no comparison.
  if (prev.now !== next.now) {
    return false
  }
  const before: Readonly<Record<string, unknown>> = prev
  const after: Readonly<Record<string, unknown>> = next
  const keys = Object.keys(after)
  return (
    keys.length === Object.keys(before).length &&
    keys.every((key) =>
      key === 'item'
        ? sameItem(prev.item, next.item)
        : key === 'searchMatch'
          ? sameBotItemSearchMatch(prev.searchMatch, next.searchMatch)
          : Object.is(before[key], after[key])
    )
  )
}

export type BotItemRowAction = { kind: 'open' } | { kind: 'done' } | { kind: 'cancel' }

function BotItemRowView({
  bot,
  item,
  stale,
  snoozed = false,
  snoozing,
  unseen,
  selected,
  selecting,
  now,
  onSelect,
  onAction,
  face = null,
  place = null,
  tabbable = true,
  listItem = true,
  searchMatch,
  enterTarget = false
}: BotItemRowProps): React.JSX.Element {
  const t = useTranslate()
  const offline = useBotItemHostOffline(bot.hostId)
  const closed = item.status === 'done' || item.status === 'canceled'
  const doneLabel = t('bots.items.row.done', 'Done')
  const snoozeLabel = t('bots.items.snooze.menu', 'Snooze')
  const cancelLabel = t('bots.items.row.cancel', 'Cancel')
  const question = !stale && !snoozed && item.status === 'needs_you' ? item.question : null
  const wait = !snoozed && item.status === 'waiting' ? item.wait : null
  const descriptionText = question
    ? question.text
    : wait
      ? wait.text
      : (item.descriptionSnippet ?? '')
  const questionId = useId()
  const checkbox = selecting || selected
  const { rowRef, triggerRef, ...menu } = useMenuPointerExitClose<
    HTMLDivElement,
    HTMLButtonElement
  >()
  const titleSnippet =
    searchMatch && searchMatch.titleRanges.length > 0
      ? botItemTitleSnippet(item.title, searchMatch.titleRanges)
      : null
  return (
    <div
      ref={rowRef}
      role={listItem ? 'listitem' : undefined}
      data-bot-item={item.number}
      className={cn(
        'group/item relative flex min-w-0 items-start gap-2 rounded-sm px-2 py-1 hover:bg-accent has-[:focus-visible]:bg-accent has-[[aria-expanded=true]]:bg-accent has-[[data-state=open]]:bg-accent',
        enterTarget &&
          '[[data-bot-items-scroller]:has([data-bot-items-search-input]:focus)_&]:bg-accent',
        selected && 'bg-accent'
      )}
    >
      <span className="group/check flex h-5 w-4 shrink-0 items-center justify-center">
        <span className={cn('flex', checkbox ? 'hidden' : 'group-hover/check:hidden')}>
          <BotItemStatusIcon status={item.status} live={itemLive(item)} stale={stale || snoozed} />
        </span>
        <Checkbox
          tabIndex={tabbable ? undefined : -1}
          aria-label={t('bots.items.row.select', 'Select {{title}}', { title: item.title })}
          checked={selected}
          className={cn('size-3.5', !checkbox && 'hidden group-hover/check:flex')}
          onClick={(event) => {
            event.preventDefault()
            onSelect(item, !selected, event.shiftKey)
          }}
        />
      </span>
      {face ? <BotItemRowFace bot={face} /> : null}
      <BotRowHoverCard
        card={({ close }) => (
          <BotItemHoverCard
            bot={bot}
            item={item}
            question={question}
            wait={wait}
            onOpen={() => onAction(item, { kind: 'open' })}
            onClose={close}
          />
        )}
      >
        <TextTooltip text={descriptionText ? undefined : item.title}>
          <button
            type="button"
            data-bot-item-open=""
            tabIndex={tabbable ? undefined : -1}
            aria-describedby={descriptionText ? questionId : undefined}
            className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            onClick={() => onAction(item, { kind: 'open' })}
          >
            <span className="flex min-w-0 items-start">
              <BotItemNumberColumn number={item.number} ranges={searchMatch?.numberRanges} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-[13px] leading-5',
                      closed ? 'text-muted-foreground' : 'text-foreground'
                    )}
                  >
                    {titleSnippet ? (
                      <BotSearchMarkedText text={titleSnippet.text} ranges={titleSnippet.ranges} />
                    ) : (
                      item.title
                    )}
                  </span>
                  {/* Only open rows have hover actions, so only they give the age up to them. */}
                  <span
                    className={cn(
                      'flex shrink-0 items-center gap-2',
                      !closed &&
                        'group-has-[:focus-visible]/item:invisible group-hover/item:invisible group-has-[[aria-expanded=true]]/item:invisible'
                    )}
                  >
                    {unseen ? (
                      <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
                    ) : null}
                    {snoozed && item.snoozedUntil !== null ? (
                      <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        {t('bots.items.snooze.rowUntil', 'until {{when}}', {
                          when: formatBotItemSnoozeTime(item.snoozedUntil, now)
                        })}
                      </span>
                    ) : (
                      <span className="text-xs tabular-nums text-muted-foreground @max-[284px]:hidden">
                        {formatShortTimeAgo(botItemActivityAt(item, now), now)}
                      </span>
                    )}
                  </span>
                </span>
                {/* A group's list names the chat a row is from on a quiet second line. */}
                {place ? (
                  <span className="block truncate text-xs leading-4 text-muted-foreground">
                    {place}
                  </span>
                ) : null}
              </span>
            </span>
          </button>
        </TextTooltip>
      </BotRowHoverCard>
      {descriptionText ? (
        <span id={questionId} hidden>
          {descriptionText}
        </span>
      ) : null}
      {closed ? null : (
        // Keep actions in the tab order so focus can move from the title to an action.
        <span
          className={cn(
            BOT_ITEM_ROW_ACTION_OVERLAY,
            'pointer-events-none flex gap-0.5 opacity-0 group-has-[:focus-visible]/item:pointer-events-auto group-has-[:focus-visible]/item:opacity-100 group-hover/item:pointer-events-auto group-hover/item:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100'
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-on-accent"
                size="icon-xs"
                aria-label={doneLabel}
                disabled={offline}
                tabIndex={tabbable ? undefined : -1}
                onClick={() => onAction(item, { kind: 'done' })}
              >
                <Check className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {doneLabel}
            </TooltipContent>
          </Tooltip>
          <DropdownMenu open={menu.open} onOpenChange={menu.onOpenChange}>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger
                  asChild
                  ref={triggerRef}
                  {...menu.triggerProps}
                  disabled={offline}
                >
                  <Button
                    variant="ghost-on-accent"
                    size="icon-xs"
                    aria-label={snoozeLabel}
                    tabIndex={tabbable ? undefined : -1}
                  >
                    <Clock className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {snoozeLabel}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" {...menu.contentProps}>
              <BotItemSnoozeMenuItems
                items={[item]}
                snoozing={snoozing}
                inSubmenu={false}
                disabled={offline}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-on-accent"
                size="icon-xs"
                aria-label={cancelLabel}
                disabled={offline}
                tabIndex={tabbable ? undefined : -1}
                onClick={() => onAction(item, { kind: 'cancel' })}
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {cancelLabel}
            </TooltipContent>
          </Tooltip>
        </span>
      )}
    </div>
  )
}

/** Memoized: an update re-renders only the rows whose item or flags changed, so its handlers take the
 *  item and stay the same across the list's renders. The item compares by value, as every host read
 *  decodes every item anew; only the rows drawn pay the comparison. */
export const BotItemRow = memo(BotItemRowView, sameRowProps)
