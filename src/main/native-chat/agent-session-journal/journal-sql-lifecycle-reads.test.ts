import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { migrateJournalDomainSchema } from './database/journal-domain-migrations'
import { readJournalDomainLifecycle } from './journal-sql-lifecycle-reads'

const target = { sessionId: 'chat', epoch: 'epoch' }
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'mio-lifecycle-reads-'))
  const db = new Database(join(directory, 'journal.sqlite'))
  migrateJournalDomainSchema(db)
  cleanups.push(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  return db
}

function signOutAtFence(db: Database.Database, fence: number): void {
  db.prepare(`INSERT INTO journal_submission_attempts(
      session_id,epoch,message_id,attempt_sequence,attempt_index,current,item_id,ordinal,
      submitted_at,fingerprint,dispatch_state,dispatch_fence,signed_out,payload_json)
    VALUES('chat','epoch','m1',1,0,1,'i1',1,1000,'fp','dispatched',?,1,'{}')`).run(fence)
}

function signedOut(db: Database.Database, input: { fence: number; launchFence?: number }): boolean {
  const result = readJournalDomainLifecycle(db, target, { kind: 'outgrown-child', input })
  return result.kind === 'outgrown-child' && result.child.signedOut
}

it('reads a reattached run’s signed-out attempt between its launch and current fences', () => {
  const db = fixture()
  // The attempt belongs to the owner at fence 5; the same run was reattached at fence 9.
  signOutAtFence(db, 5)
  expect(signedOut(db, { fence: 9, launchFence: 5 })).toBe(true)
  // Without the run's launch fence the read stays exact, and a fence before it never matches.
  expect(signedOut(db, { fence: 9 })).toBe(false)
  expect(signedOut(db, { fence: 9, launchFence: 6 })).toBe(false)
  expect(signedOut(db, { fence: 4, launchFence: 5 })).toBe(false)
  expect(signedOut(db, { fence: 5 })).toBe(true)
})
