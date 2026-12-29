import type { DatabaseSync } from 'node:sqlite'
import type { QaWebhookRun } from './github-webhook-receiver'

export function qaWebhookRunRegistered(db: DatabaseSync, run: QaWebhookRun): boolean {
  const row = db
    .prepare(`SELECT owner,repo,issue_number,marker FROM qa_webhook_runs WHERE run_id=?`)
    .get(run.runId) as
    | { owner: string; repo: string; issue_number: number; marker: string }
    | undefined
  return Boolean(
    row &&
    row.owner.toLowerCase() === run.owner.toLowerCase() &&
    row.repo.toLowerCase() === run.repo.toLowerCase() &&
    row.issue_number === run.issueNumber &&
    row.marker === run.marker
  )
}
