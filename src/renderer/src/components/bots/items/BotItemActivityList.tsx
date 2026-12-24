// An item's Activity on a rail: comments on one quiet surface, and between them one muted line per event
// (worker started and finished from the worker's record, edits, links and status changes).
import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import {
  botItemActivity,
  botItemLiveAskKey,
  botItemWaitEntryKey
} from '../../../../../shared/bots/bot-item-activity'
import { BotItemActivityRow } from './BotItemActivityRow'
import { BotItemCommentCard } from './BotItemCommentCard'
import { BotItemCommentWaitCard } from './BotItemCommentWaitCard'
import { BotItemWaitCard } from './BotItemWaitCard'
import { botItemCommentDraftScope } from './bot-item-comment-draft'
import { revealBotItemComment } from './bot-item-comment-reveal'
import { useBotItemOffline } from './bot-item-offline-context'
import type { BotItemQuickReplyActions } from './use-bot-item-question-steps'
import type { BotItemPendingComments } from '../../../../../shared/bots/bot-item-pending-comments'
import { botItemPendingWordsBesideAnswers } from '../../../../../shared/bots/bot-item-sent-answers'
import { NATIVE_CHAT_QUOTE_SOURCE_PROPS } from '../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { BotCollaborationFilterBar } from '../BotCollaborationFilterBar'
import {
  filterBotCollaboration,
  type BotCollaborationFilter
} from '../bot-collaboration-filter-model'
import {
  botItemAnswerTo,
  botItemUnansweredComment
} from '../../../../../shared/bots/bot-item-comment-wait'

export type BotItemActivityHandle = {
  reveal: (eventId: string, mark: 'focus' | 'flash') => void
}

export function BotItemActivityList({
  bot,
  item,
  events,
  pending,
  quickReplies,
  ref
}: {
  bot: Bot
  item: BotItem
  events: readonly BotItemEvent[]
  /** Comments sent from the box the host's read doesn't show yet: last, as they were sent. */
  pending?: BotItemPendingComments
  /** What the waiting question's quick replies do; absent where the item takes no comment (deleted). */
  quickReplies?: BotItemQuickReplyActions
  ref?: Ref<BotItemActivityHandle>
}): React.JSX.Element {
  const t = useTranslate()
  const offline = useBotItemOffline()
  const entries = botItemActivity(item, events)
  const waitKey = botItemWaitEntryKey(item, entries)
  const liveAskId = botItemLiveAskKey(entries)
  const list = useRef<HTMLDivElement | null>(null)
  const [filter, setFilter] = useState<BotCollaborationFilter>('all')
  const unanswered = pending?.shown.at(-1)?.event ?? botItemUnansweredComment(events)
  const [openedOn] = useState(unanswered?.id)
  // The comment a waiting card last stood under: its answer opens out of that card.
  const [waitedOn, setWaitedOn] = useState<string | null>(null)
  const grownId = waitedOn === null ? undefined : botItemAnswerTo(events, waitedOn)?.id
  const { rows, counts } = filterBotCollaboration(entries, filter, waitKey)
  const reveal: BotItemActivityHandle['reveal'] = (eventId, mark) => {
    if (filter !== 'all' && !rows.some((entry) => entry.key === eventId)) {
      flushSync(() => setFilter('all'))
    }
    revealBotItemComment(list.current, eventId, mark)
  }
  useImperativeHandle(ref, () => ({ reveal }))
  // The rail runs through the event glyphs; each glyph and card sits on the panel fill over it.
  return (
    <>
      {counts.all > 0 || filter !== 'all' ? (
        <BotCollaborationFilterBar value={filter} counts={counts} onChange={setFilter} />
      ) : null}
      {filter !== 'all' && rows.length === 0 ? (
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          {t('bots.collaboration.empty', 'No activity matches this filter.')}
        </p>
      ) : null}
      <div
        ref={list}
        // Comments and events quote into the item's comment box, as replies do into chat's composer.
        {...NATIVE_CHAT_QUOTE_SOURCE_PROPS}
        className="relative flex flex-col before:absolute before:inset-y-2.5 before:left-[9.5px] before:w-px before:bg-foreground/12"
      >
        {rows.map((entry) => {
          if (entry.kind === 'comment') {
            return (
              <BotItemCommentCard
                key={entry.key}
                bot={bot}
                item={item}
                // A several-question card stays live until the host read confirms the send.
                entry={
                  quickReplies?.sent?.has(entry.event.id) &&
                  quickReplies.steps?.askId !== entry.event.id
                    ? { ...entry, waiting: false }
                    : entry
                }
                onJump={(eventId) => reveal(eventId, 'focus')}
                liveAskId={liveAskId}
                offline={offline}
                quickReplies={quickReplies}
                grows={entry.event.id === grownId}
              />
            )
          }
          return <BotItemActivityRow key={entry.key} entry={entry} item={item} />
        })}
        {item.status === 'waiting' && item.wait ? (
          <BotItemWaitCard text={item.wait.text} at={item.wait.at} />
        ) : null}
        {unanswered ? (
          <BotItemCommentWaitCard
            key={unanswered.id}
            bot={bot}
            item={item}
            comment={unanswered}
            held={unanswered.id !== openedOn}
            onShown={setWaitedOn}
          />
        ) : null}
        {/* Last, as sent: never placed by this machine's clock among the host's events. */}
        {pending?.shown.map((sending) => {
          const { event, failed, intent } = sending
          const shown = intent && quickReplies?.sent?.get(intent.askId)
          const ask = intent
            ? entries.find((entry) => entry.kind === 'comment' && entry.event.id === intent.askId)
            : undefined
          const onLines =
            intent &&
            shown &&
            ask?.kind === 'comment' &&
            ask.answers &&
            intent.answers.every(
              (words, index) =>
                !words ||
                (shown[index] === words &&
                  (!ask.answers?.[index] ||
                    (intent.shape.decisions.length > 1 && ask.byOrder?.[index])))
            )
          const beside = onLines ? botItemPendingWordsBesideAnswers(sending) : null
          return (
            <BotItemCommentCard
              key={event.id}
              bot={bot}
              item={item}
              entry={beside === null ? { event } : { event, beside }}
              stagedScope={botItemCommentDraftScope(bot, item.uid)}
              failed={
                failed
                  ? {
                      retry: () => pending.retry(event.id),
                      discard: () => pending.discard(event.id)
                    }
                  : undefined
              }
              offline={offline}
            />
          )
        })}
      </div>
      {entries.some((entry) => entry.kind !== 'worker' && entry.kind !== 'event') ||
      pending?.shown.length ? null : (
        <p className="pt-0.5 text-xs leading-[18px] text-muted-foreground">
          {t('bots.items.activity.noComments', 'No comments yet.')}
        </p>
      )}
    </>
  )
}
