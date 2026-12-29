import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

const DEFAULT_TTL_MS = 10 * 60_000

export class GitHubAppCallbackStateStore {
  private readonly states = new Map<string, number>()

  constructor(
    private readonly ttlMs = DEFAULT_TTL_MS,
    private readonly db?: DatabaseSync
  ) {
    db?.exec(`
      CREATE TABLE IF NOT EXISTS qa_github_app_callback_states (
        state TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL
      );
    `)
  }

  issue(now = Date.now()): string {
    this.prune(now)
    const state = randomUUID()
    const expiresAt = now + this.ttlMs
    if (this.db) {
      this.db
        .prepare('INSERT INTO qa_github_app_callback_states(state,expires_at) VALUES(?,?)')
        .run(state, expiresAt)
    } else {
      this.states.set(state, expiresAt)
    }
    return state
  }

  consume(state: string, now = Date.now()): boolean {
    if (this.db) {
      this.db.prepare('DELETE FROM qa_github_app_callback_states WHERE expires_at<=?').run(now)
      const result = this.db
        .prepare('DELETE FROM qa_github_app_callback_states WHERE state=? AND expires_at>?')
        .run(state, now)
      return result.changes > 0
    }
    this.prune(now)
    const expiresAt = this.states.get(state)
    if (expiresAt === undefined) {
      return false
    }
    this.states.delete(state)
    return expiresAt > now
  }

  private prune(now: number) {
    if (this.db) {
      this.db.prepare('DELETE FROM qa_github_app_callback_states WHERE expires_at<=?').run(now)
      return
    }
    for (const [state, expiresAt] of this.states) {
      if (expiresAt <= now) {
        this.states.delete(state)
      }
    }
  }
}
