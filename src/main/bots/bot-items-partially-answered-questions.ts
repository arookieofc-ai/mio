// Multi-question Needs you items where an earlier owner comment already answered at least one line,
// read for item views so a hover card can show the ask as partially answered instead of open.
import type SyncDatabase from '../sqlite/sync-database'
import { botItemEventId } from '../../shared/bots/bot-items'
import { botItemQuestionShape } from '../../shared/bots/bot-item-ask'
import { botItemQuestionPairing } from '../../shared/bots/bot-item-question-answers'
import { eventRecordOf, eventViewOf } from './bot-items-rows'
import type { BotItemEventRecord, BotItemRecord } from './bot-items-schema'

export function botItemsPartiallyAnsweredQuestions(
  db: SyncDatabase,
  items: readonly BotItemRecord[],
  questions: Record<string, BotItemEventRecord>
): Record<string, boolean> {
  const partiallyAnsweredQuestions: Record<string, boolean> = {}
  const multiQuestionItems = items.flatMap((item) => {
    const question = item.status === 'needs_you' ? questions[item.uid] : undefined
    return question && botItemQuestionShape(question.data).decisions.length > 1
      ? [{ item, question }]
      : []
  })
  if (multiQuestionItems.length === 0) {
    return partiallyAnsweredQuestions
  }
  const hasOwnerCommentAfter = db.prepare(
    `SELECT 1 FROM item_events
       WHERE item_uid = ? AND id > ? AND kind = 'commented'
         AND json_extract(actor, '$.kind') = 'owner'
       LIMIT 1`
  )
  const readAskEvents = db.prepare(
    `SELECT * FROM item_events WHERE item_uid = ?
       AND (id >= ? OR (kind = 'commented' AND json_extract(data, '$.ask') IS NOT NULL))
     ORDER BY id`
  )
  for (const { item, question } of multiQuestionItems) {
    if (!hasOwnerCommentAfter.get(item.uid, question.id)) {
      continue
    }
    const askEvents = readAskEvents
      .all(item.uid, question.id)
      .map((row) => eventViewOf(eventRecordOf(row)))
    const entry = botItemQuestionPairing(item, askEvents).questions.get(botItemEventId(question.id))
    if (entry?.answers.some(Boolean)) {
      partiallyAnsweredQuestions[item.uid] = true
    }
  }
  return partiallyAnsweredQuestions
}
