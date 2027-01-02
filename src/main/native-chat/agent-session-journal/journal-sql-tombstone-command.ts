import type Database from '../../sqlite/sync-database'
import { agentJournalItemKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { applyJournalDomainTombstone } from './journal-domain-item-removal'
import { finishJournalSqlCommand } from './journal-sql-command-result'
import type { JournalCommandFor } from './journal-writer-command'
import { JournalGoalAttachmentInverse } from './writing/journal-goal-attachment-inverse'

/** Goal withdrawal uses only this handle's acknowledged proof of exclusive ownership. */
export function applyJournalSqlTombstoneCommand(
  db: Database.Database,
  stateDirectory: string,
  command: JournalCommandFor<'tombstone' | 'goal-withdraw'>,
  savedAt: number
) {
  const { target, operation } = command
  const result = applyJournalDomainTombstone(
    db,
    target,
    operation.kind === 'goal-withdraw' ? { ...operation, releasedUploads: [] } : operation,
    savedAt
  )
  const commit = finishJournalSqlCommand(
    db,
    stateDirectory,
    command,
    { ...result, cards: [], receipts: [], inputChanged: true },
    result.cursor,
    [{ kind: 'tombstone', epoch: target.epoch, seq: result.cursor.sequence }],
    [...result.items.map((item) => item.itemId), ...result.removedItemIds]
  )
  if (operation.kind === 'goal-withdraw') {
    const goals = new JournalGoalAttachmentInverse()
    if (command.facts?.goals) {
      goals.adopt(command.facts.goals)
    }
    const withdrawal = goals.withdrawUploadIds(agentJournalItemKey(operation.identity))
    if (withdrawal.releasedUploads.length > 0) {
      const deleteClaim = db.prepare(
        'DELETE FROM agent_session_attachment_claims WHERE upload_id = ? AND session_id = ?'
      )
      for (const uploadId of withdrawal.releasedUploads) {
        deleteClaim.run(uploadId, target.sessionId)
      }
    }
    withdrawal.commit()
    commit.goals = goals.snapshot()
  }
  return commit
}
