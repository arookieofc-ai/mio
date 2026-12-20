import { useState } from 'react'
import {
  AlarmClock,
  AlarmClockOff,
  ChevronRight,
  CircleCheck,
  CircleX,
  Link,
  Pencil,
  Play,
  Plus
} from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  BOT_ITEM_STATUSES,
  type BotItem,
  type BotItemEvent
} from '../../../../../shared/bots/bot-items'
import {
  botItemWorkerStopReason,
  type BotItemActivityEntry
} from '../../../../../shared/bots/bot-item-activity'
import { botItemActorName } from '../../../../../shared/bots/bot-item-actor-name'
import { botItemStatusName } from './bot-item-status-name'
import { NativeChatMessageTimestamp } from '../../native-chat/messages/rows/NativeChatMessageTimestamp'
import { BotItemStatusIcon } from './BotItemStatusIcon'
import { BotItemLinkedRefs } from './BotItemLinkedRefs'
import { BOT_ITEM_MARKDOWN_MUTED, BotItemMarkdown } from './BotItemMarkdown'
import { formatBotItemSnoozeTime } from './bot-item-snooze-time'

const ACTOR = 'font-medium text-foreground/80'
// Where a linked event's refs go in its translated sentence.
const LINKS_SLOT = '\u0000'

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function statusWord(value: unknown, t: Translate): string {
  const status = BOT_ITEM_STATUSES.find((entry) => entry === value)
  return status ? botItemStatusName(status, t) : str(value)
}

function fieldName(field: string, t: Translate): string {
  return field === 'doneMeans'
    ? t('bots.items.field.doneMeansLower', 'done means')
    : field === 'description'
      ? t('bots.items.field.description', 'description')
      : t('bots.items.field.title', 'title')
}

function Diff({ from, to }: { from: string; to: string }): React.JSX.Element {
  return (
    <span className="mt-0.5 flex flex-col gap-px border-l-2 border-border pl-2">
      {from ? <del className="text-muted-foreground">{from}</del> : null}
      {to ? <span className="text-foreground">{to}</span> : null}
    </span>
  )
}

/** "changed done means ›": the before and after open on click. */
function FieldChange({
  by,
  field,
  change,
  onOpenChange
}: {
  by: React.ReactNode
  field: string
  change: unknown
  onOpenChange?: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const diff: { from?: unknown; to?: unknown } =
    typeof change === 'object' && change !== null ? change : {}
  return (
    <span className="block">
      {by}{' '}
      <button
        type="button"
        aria-expanded={open}
        className="inline-flex items-center gap-0.5 hover:text-foreground"
        onClick={() => {
          setOpen(!open)
          onOpenChange?.(!open)
        }}
      >
        {t('bots.items.activity.changed', 'changed {{field}}', { field: fieldName(field, t) })}
        <ChevronRight className={open ? 'size-3 rotate-90' : 'size-3'} />
      </button>
      {open ? <Diff from={str(diff.from)} to={str(diff.to)} /> : null}
    </span>
  )
}

function EventBody({
  event,
  item,
  onOpenChange
}: {
  event: BotItemEvent
  item: BotItem
  onOpenChange?: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const by = <b className={ACTOR}>{botItemActorName(event, item, t)}</b>
  const { data } = event
  switch (event.kind) {
    case 'commented':
      return <>{str(data.text)}</>
    case 'edited': {
      const fields = typeof data.fields === 'object' && data.fields !== null ? data.fields : {}
      return (
        <>
          {Object.entries(fields).map(([field, change]) => (
            <FieldChange
              key={field}
              by={by}
              field={field}
              change={change}
              onOpenChange={onOpenChange}
            />
          ))}
        </>
      )
    }
    case 'status': {
      const note = str(data.note)
      const closed = (value: unknown) => value === 'done' || value === 'canceled'
      const reopened = closed(data.from) && !closed(data.to)
      return (
        <>
          {by}{' '}
          {data.to === 'done'
            ? t('bots.items.activity.closed', 'marked this done')
            : data.to === 'canceled'
              ? t('bots.items.activity.canceled', 'canceled this')
              : reopened
                ? t('bots.items.activity.reopened', 'reopened this')
                : t('bots.items.activity.moved', 'moved this to')}
          {closed(data.to) || reopened ? null : (
            <>
              {' '}
              <b className={ACTOR}>{statusWord(data.to, t)}</b>
            </>
          )}
          {note ? (
            <BotItemMarkdown text={note} className={cn(BOT_ITEM_MARKDOWN_MUTED, 'mt-0.5')} />
          ) : null}
        </>
      )
    }
    case 'made':
      return (
        <>
          {by}{' '}
          {data.status === 'needs_you'
            ? t('bots.items.activity.madeNeedsYou', 'added this item as Needs you')
            : t('bots.items.activity.made', 'added this item')}
        </>
      )
    case 'linked': {
      // The sentence is translated around its refs, which render with their own break points.
      const [before = '', after = ''] = t('bots.items.activity.linked', 'linked {{links}}', {
        links: LINKS_SLOT
      }).split(LINKS_SLOT)
      return (
        <>
          {by} {before}
          <BotItemLinkedRefs links={Array.isArray(data.links) ? data.links.map(String) : []} />
          {after}
        </>
      )
    }
    case 'snoozed':
      return (
        <>
          {by}{' '}
          {typeof data.until === 'number'
            ? t('bots.items.activity.snoozed', 'snoozed this until {{when}}', {
                when: formatBotItemSnoozeTime(data.until, event.at)
              })
            : t('bots.items.activity.snoozedBare', 'snoozed this')}
        </>
      )
    case 'unsnoozed':
      // Ended early by a new question, a close or the owner's own move: the next line says which.
      return data.early ? (
        <>{t('bots.items.activity.snoozeEnded', 'Back from snooze early')}</>
      ) : (
        <>
          {by} {t('bots.items.activity.unsnoozed', 'unsnoozed this')}
        </>
      )
  }
}

function WorkerBody({
  entry
}: {
  entry: Extract<BotItemActivityEntry, { kind: 'worker' }>
}): React.JSX.Element {
  const t = useTranslate()
  const title = <b className={ACTOR}>{entry.link.title ?? entry.link.ref}</b>
  if (entry.phase === 'started') {
    return (
      <>
        {t('bots.items.activity.workerStarted', 'Worker started:')} {title}
      </>
    )
  }
  const failed = entry.link.state === 'failed' || entry.link.state === 'stopped'
  const reason = botItemWorkerStopReason(entry.link)
  return (
    <>
      {failed
        ? t('bots.items.activity.workerFailed', 'Worker stopped:')
        : t('bots.items.activity.workerFinished', 'Worker finished:')}{' '}
      {title}
      {reason ? ` - ${reason}` : null}
      {entry.link.report ? <span className="block">{entry.link.report.subject}</span> : null}
    </>
  )
}

function EntryIcon({
  entry
}: {
  entry: Exclude<BotItemActivityEntry, { kind: 'comment' }>
}): React.JSX.Element | null {
  if (entry.kind === 'worker') {
    if (entry.phase === 'started') {
      return <Play className="size-3" />
    }
    return entry.link.state === 'failed' || entry.link.state === 'stopped' ? (
      <CircleX className="size-3" />
    ) : (
      <CircleCheck className="size-3" />
    )
  }
  const { event } = entry
  switch (event.kind) {
    case 'made':
      return <Plus className="size-3" />
    case 'edited':
      return <Pencil className="size-3" />
    case 'linked':
      return <Link className="size-3" />
    case 'snoozed':
      return <AlarmClock className="size-3" />
    case 'unsnoozed':
      return <AlarmClockOff className="size-3" />
    case 'status': {
      const status = BOT_ITEM_STATUSES.find((entry) => entry === event.data.to)
      return status ? <BotItemStatusIcon status={status} /> : null
    }
    case 'commented':
      return null
  }
}

export function BotItemActivityRow({
  entry,
  item
}: {
  entry: Exclude<BotItemActivityEntry, { kind: 'comment' }>
  item: BotItem
}): React.JSX.Element {
  const [openEdits, setOpenEdits] = useState(0)
  return (
    <div className="relative flex min-w-0 flex-wrap items-start gap-x-2 py-[3px] text-xs leading-[18px] text-muted-foreground">
      <span
        className={cn(
          'flex h-[18px] w-5 shrink-0 items-center justify-center bg-sidebar',
          openEdits === 0 && 'self-center'
        )}
      >
        <EntryIcon entry={entry} />
      </span>
      {/* Any long word (a path, a URL, a linked ref) wraps, so the page never scrolls sideways. */}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {entry.kind === 'worker' ? (
          <WorkerBody entry={entry} />
        ) : (
          <EventBody
            event={entry.event}
            item={item}
            onOpenChange={(open) => setOpenEdits((count) => Math.max(0, count + (open ? 1 : -1)))}
          />
        )}
      </div>
      <NativeChatMessageTimestamp
        timestamp={entry.at}
        // A narrow pane puts the time under the line, so dates don't squeeze it.
        className="shrink-0 text-2xs text-muted-foreground @max-[340px]:basis-full @max-[340px]:pl-7"
      />
    </div>
  )
}
