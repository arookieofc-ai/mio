import { createHash, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { RelayIdentity } from './relay-accounts.js'

const sessionLifetime = 90 * 86400_000
const accessLifetime = 15 * 60_000
export const secret = () => randomBytes(32).toString('base64url')
export const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('base64url')

export function relaySessions(
  db: DatabaseSync,
  ownerId: string,
  find: (id: unknown) => RelayIdentity | null
) {
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    refresh TEXT PRIMARY KEY, access TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, deadline INTEGER NOT NULL,
    user_id TEXT NOT NULL
  )`)
  if (
    !db
      .prepare('PRAGMA table_info(sessions)')
      .all()
      .some((column) => column.name === 'user_id')
  ) {
    db.exec('BEGIN IMMEDIATE')
    try {
      // Only the original installation account could have issued pre-registration sessions.
      db.exec('ALTER TABLE sessions ADD COLUMN user_id TEXT')
      db.prepare('UPDATE sessions SET user_id=?').run(ownerId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const save = db.prepare(
    'INSERT INTO sessions(refresh,access,expires,deadline,user_id) VALUES (?, ?, ?, ?, ?)'
  )
  const rotate = db.prepare(
    'UPDATE sessions SET refresh=?, access=?, expires=? WHERE refresh=? AND deadline>? RETURNING user_id'
  )
  const revoke = db.prepare('DELETE FROM sessions WHERE refresh=?')
  const active = db.prepare(
    'SELECT user_id FROM sessions WHERE access=? AND expires>? AND deadline>?'
  )
  const prune = db.prepare('DELETE FROM sessions WHERE deadline<=?')
  const replies = new Map<
    string,
    { accessToken: string; refreshToken: string; expiresAt: number }
  >()
  function lookup(access: string) {
    const now = Date.now()
    return find(active.get(digest(access), now, now)?.user_id)
  }
  return {
    lookup,
    issue(cloud: RelayIdentity) {
      const now = Date.now()
      const pair = {
        accessToken: secret(),
        refreshToken: secret(),
        expiresAt: now + accessLifetime
      }
      prune.run(now)
      save.run(
        digest(pair.refreshToken),
        digest(pair.accessToken),
        pair.expiresAt,
        now + sessionLifetime,
        cloud.userId
      )
      return { ...pair, cloud }
    },
    refresh(token: string) {
      const previous = digest(token)
      const now = Date.now()
      const pair = {
        accessToken: secret(),
        refreshToken: secret(),
        expiresAt: now + accessLifetime
      }
      const updated = rotate.get(
        digest(pair.refreshToken),
        digest(pair.accessToken),
        pair.expiresAt,
        previous,
        now
      )
      if (!updated) {
        const cached = replies.get(previous)
        const cloud = cached && lookup(cached.accessToken)
        return cloud ? { ...cached, cloud } : null
      }
      const cloud = find(updated.user_id)
      if (!cloud) {
        revoke.run(digest(pair.refreshToken))
        return null
      }
      // The desktop retries an ambiguous refresh once inside the rotation grace period.
      replies.set(previous, pair)
      setTimeout(() => replies.delete(previous), 60_000).unref()
      return { ...pair, cloud }
    },
    logout(token: string) {
      const id = digest(token)
      const rotated = replies.get(id)
      revoke.run(rotated ? digest(rotated.refreshToken) : id)
      replies.delete(id)
    }
  }
}
