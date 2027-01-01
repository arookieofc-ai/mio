import type Database from '../../sqlite/sync-database'
import type { JournalDomainSubmissionTarget as Target } from './journal-domain-submission-records'

export function readJournalItemAlias(db: Database.Database, target: Target, key: string) {
  return db
    .prepare(
      'SELECT item_id FROM journal_item_aliases WHERE session_id=? AND epoch=? AND provider_item_id=?'
    )
    .get(target.sessionId, target.epoch, key)
}

export function canonicalItemId(db: Database.Database, target: Target, key: string): string {
  const alias = readJournalItemAlias(db, target, key)
  return alias ? String(alias.item_id) : key
}

export function readJournalTombstone(db: Database.Database, target: Target, itemId: string) {
  return db
    .prepare(
      'SELECT revision FROM journal_item_tombstones WHERE session_id=? AND epoch=? AND item_id=?'
    )
    .get(target.sessionId, target.epoch, itemId)
}

export function clearJournalTombstone(db: Database.Database, target: Target, itemId: string): void {
  db.prepare(
    'DELETE FROM journal_item_tombstones WHERE session_id=? AND epoch=? AND item_id=?'
  ).run(target.sessionId, target.epoch, itemId)
}
