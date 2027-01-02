import type Database from '../../sqlite/sync-database'
import type { JournalDomainSubmissionTarget } from './journal-domain-submission-records'

export function readJournalSequenceRow(
  db: Database.Database,
  target: JournalDomainSubmissionTarget
) {
  return db
    .prepare('SELECT last_sequence FROM journal_chat_state WHERE session_id=? AND epoch=?')
    .get(target.sessionId, target.epoch)
}

export function journalWriterCursor(
  db: Database.Database,
  target: JournalDomainSubmissionTarget,
  operation: 'command turn' | 'input recovery' | 'queue command'
) {
  if (!db.isTransaction) {
    throw new Error(`journal ${operation} requires its writer transaction`)
  }
  const head = readJournalSequenceRow(db, target)
  if (!head) {
    throw new Error(`journal ${operation} targets a retired chat epoch`)
  }
  return { epoch: target.epoch, sequence: Number(head.last_sequence) }
}

export function journalFencedWriterHead(
  db: Database.Database,
  target: JournalDomainSubmissionTarget,
  operation: 'dispatch' | 'control command' | 'tombstone'
) {
  if (!db.isTransaction) {
    throw new Error(`journal ${operation} requires its writer transaction`)
  }
  const head = db
    .prepare(`SELECT last_sequence, highest_fence FROM journal_chat_state
    WHERE session_id=? AND epoch=?`)
    .get(target.sessionId, target.epoch)
  if (!head) {
    throw new Error(`journal ${operation} targets a retired chat epoch`)
  }
  return head
}
