// Multi-question Needs you items where an earlier owner comment already answered at least one line,
// read for item views so a hover card can show the ask as partially answered instead of open. One
// batched query reads every such ask's events; pairing them is pure.
import { botItemEventId, type BotItemEvent } from '../../shared/bots/bot-items'
import { botItemQuestionShape } from '../../shared/bots/bot-item-ask'
import { botItemQuestionPairing } from '../../shared/bots/bot-item-question-answers'
import { eventRecordOf, eventViewOf } from './bot-items-rows'
import type { BotItemEventRecord, BotItemRecord } from './bot-items-schema'
import { BotItemsTables } from './bot-items-tables'

type BotItemAskToPair = { item: BotItemRecord; question: BotItemEventRecord }

/** The items whose current Needs you ask is multi-question: only those can read as partially answered. */
function botItemMultiQuestionAsks(
  items: readonly BotItemRecord[],
  questions: Record<string, BotItemEventRecord>
): BotItemAskToPair[] {
  return items.flatMap((item) => {
    const question = item.status === 'needs_you' ? questions[item.uid] : undefined
    return question && botItemQuestionShape(question.data).decisions.length > 1
      ? [{ item, question }]
      : []
  })
}

/** Which asks an owner comment after the current one already answered in part. `eventsOf` holds each
 *  item's events from its ask on, plus every later ask and earlier commented ask (ordered by id). */
function botItemsPartiallyAnsweredQuestions(
  asks: readonly BotItemAskToPair[],
  eventsOf: (item: BotItemRecord) => readonly BotItemEvent[]
): Record<string, boolean> {
  const partiallyAnsweredQuestions: Record<string, boolean> = Object.create(null)
  for (const { item, question } of asks) {
    const entry = botItemQuestionPairing(item, eventsOf(item)).questions.get(
      botItemEventId(question.id)
    )
    if (entry?.answers.some(Boolean)) {
      partiallyAnsweredQuestions[item.uid] = true
    }
  }
  return partiallyAnsweredQuestions
}

export class BotItemsPartiallyAnsweredReads extends BotItemsTables {
  /** Multi-question asks an owner answered in part: their ask events in one batched read. */
  protected readPartiallyAnsweredQuestions(
    items: readonly BotItemRecord[],
    questions: Record<string, BotItemEventRecord>
  ): Record<string, boolean> {
    const asks = botItemMultiQuestionAsks(items, questions)
    if (asks.length === 0) {
      return {}
    }
    const named = asks.map(({ item, question }) => ({ uid: item.uid, ask: question.id }))
    const events: Record<string, BotItemEvent[]> = Object.create(null)
    const rows = this.db
      .prepare(
        `SELECT DISTINCT item_events.* FROM json_each(?) AS ask
           JOIN item_events
             ON item_events.item_uid = json_extract(ask.value, '$.uid')
            AND (item_events.id >= json_extract(ask.value, '$.ask')
                 OR (item_events.kind = 'commented'
                     AND json_extract(item_events.data, '$.ask') IS NOT NULL))
          WHERE EXISTS (SELECT 1 FROM item_events AS answered
                          WHERE answered.item_uid = json_extract(ask.value, '$.uid')
                            AND answered.id > json_extract(ask.value, '$.ask')
                            AND answered.kind = 'commented'
                            AND json_extract(answered.actor, '$.kind') = 'owner')
          ORDER BY item_events.id`
      )
      .all(JSON.stringify(named))
    for (const row of rows) {
      const event = eventRecordOf(row)
      ;(events[event.itemUid] ??= []).push(eventViewOf(event))
    }
    return botItemsPartiallyAnsweredQuestions(asks, (item) => events[item.uid] ?? [])
  }
}
