import type { QaWebhookRun } from './github-webhook-receiver'
import type { QaDatabase } from './qa-sqlite'

export function qaWebhookRunRegistered(db: QaDatabase, run: QaWebhookRun): boolean {
  const row = db
    .prepare(`SELECT owner,repo,issue_number,marker FROM qa_webhook_runs WHERE run_id=?`)
    .get(run.runId)
  return Boolean(
    row &&
    String(row.owner).toLowerCase() === run.owner.toLowerCase() &&
    String(row.repo).toLowerCase() === run.repo.toLowerCase() &&
    Number(row.issue_number) === run.issueNumber &&
    String(row.marker) === run.marker
  )
}
