import type Database from '../../../sqlite/sync-database'
import {
  JOURNAL_ASYNC_QUESTION_INDEX,
  JOURNAL_PERSON_PROMPT_INDEX
} from './journal-async-question-index'

// Built after the host is serving, when the writer is idle and WAL-admitted: sync table scans over
// populated upgrades can exceed the chat-host startup deadline on slower disks (#53792, #57489).
// Only indexes no query pins with INDEXED BY belong here: a pin on a missing index errors the read.
const JOURNAL_DEFERRED_INDEX_SPECS = [
  { name: 'journal_items_async_question', sql: JOURNAL_ASYNC_QUESTION_INDEX },
  { name: 'journal_items_person_prompt', sql: JOURNAL_PERSON_PROMPT_INDEX }
] as const

const FIRST_TRY_MS = 30_000
const BETWEEN_INDEXES_MS = 1_000
const MAX_WAIT_MS = 5 * 60_000

function hasIndex(db: Database.Database, name: string): boolean {
  return (
    db.prepare(`SELECT 1 FROM sqlite_master WHERE type='index' AND name=?`).get(name) !== undefined
  )
}

/** One missing additive index per idle turn after serving; returns a cancel handle and notifies `onAfterBuild` after each DDL attempt. */
export function startJournalDeferredIndexes(
  db: Database.Database,
  busy: () => boolean,
  delayMs = FIRST_TRY_MS,
  onAfterBuild?: () => void
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = (waitMs: number, index: number): void => {
    if (stopped || index >= JOURNAL_DEFERRED_INDEX_SPECS.length) {
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      if (stopped) {
        return
      }
      if (busy() || db.isTransaction) {
        schedule(Math.min(waitMs * 2, MAX_WAIT_MS), index)
        return
      }
      let next = index
      try {
        while (
          next < JOURNAL_DEFERRED_INDEX_SPECS.length &&
          hasIndex(db, JOURNAL_DEFERRED_INDEX_SPECS[next]!.name)
        ) {
          next += 1
        }
      } catch {
        return
      }
      if (next >= JOURNAL_DEFERRED_INDEX_SPECS.length) {
        return
      }
      let failed = false
      try {
        db.exec(JOURNAL_DEFERRED_INDEX_SPECS[next]!.sql)
      } catch {
        failed = true
      } finally {
        onAfterBuild?.()
      }
      if (!failed) {
        schedule(BETWEEN_INDEXES_MS, next + 1)
      }
    }, waitMs)
    timer.unref?.()
  }
  schedule(delayMs, 0)
  return () => {
    stopped = true
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
  }
}

/** Idempotent start/stop owner for a worker's deferred index schedule. */
export function createJournalDeferredIndexController() {
  let started = false
  let stopFn: (() => void) | undefined
  return {
    start(
      db: Database.Database | undefined,
      readOnly: boolean,
      busy: () => boolean,
      onAfterBuild?: () => void
    ) {
      if (started || readOnly || !db) {
        return
      }
      started = true
      stopFn = startJournalDeferredIndexes(db, busy, undefined, onAfterBuild)
    },
    stop() {
      stopFn?.()
      stopFn = undefined
    }
  }
}
