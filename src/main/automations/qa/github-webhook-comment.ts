import type { DatabaseSync } from 'node:sqlite'
import type { ServerResponse } from 'node:http'
import type { QaWebhookFeedback } from './github-webhook-receiver'

export type ParsedQaComment = {
  deliveryId: string
  feedback: QaWebhookFeedback
}

export async function persistQaComment(
  db: DatabaseSync,
  sink: (feedback: QaWebhookFeedback) => Promise<void>,
  parsed: ParsedQaComment,
  respond: (res: ServerResponse, status: number, body: Record<string, unknown>) => void,
  res: ServerResponse
) {
  const existing = db
    .prepare('SELECT processed FROM qa_webhook_deliveries WHERE delivery_id=?')
    .get(parsed.deliveryId) as { processed: number } | undefined
  if (existing?.processed) {
    respond(res, 200, { accepted: true, duplicate: true })
    return
  }
  db.prepare(
    `INSERT OR IGNORE INTO qa_webhook_deliveries
       (delivery_id,run_id,owner,repo,issue_number,author,body,url,received_at)
       VALUES(?,?,?,?,?,?,?,?,?)`
  ).run(
    parsed.deliveryId,
    parsed.feedback.runId,
    parsed.feedback.owner,
    parsed.feedback.repo,
    parsed.feedback.issueNumber,
    parsed.feedback.author,
    parsed.feedback.body,
    parsed.feedback.url,
    Date.now()
  )
  try {
    await sink(parsed.feedback)
    db.prepare('UPDATE qa_webhook_deliveries SET processed=1 WHERE delivery_id=?').run(
      parsed.deliveryId
    )
    respond(res, 202, { accepted: true, duplicate: false })
  } catch (error) {
    respond(res, 503, { error: error instanceof Error ? error.message : String(error) })
  }
}
