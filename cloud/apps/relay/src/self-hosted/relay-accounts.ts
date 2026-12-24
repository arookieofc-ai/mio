import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'

export type RelayIdentity = {
  userId: string
  cloudProfileId: string
  email: string
  displayName?: string
}

type Owner = { userId: string; profileId: string; email: string; passwordHash: string }
const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{3,31}$/)
const reserved = new Set(['administrator', 'admin', 'root', 'support', 'system', 'mio-relay'])
const rowSchema = z.object({
  id: z.string(),
  profile: z.string(),
  username: z.string(),
  salt: z.string(),
  verifier: z.string()
})

function identity(row: z.infer<typeof rowSchema>): RelayIdentity {
  return {
    userId: row.id,
    cloudProfileId: row.profile,
    displayName: row.username,
    email: `${row.username}@users.invalid`
  }
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      Buffer.from(salt, 'base64url'),
      32,
      { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 },
      (error, hash) => (error ? reject(error) : resolve(hash))
    )
  })
}

export function relayAccounts(db: DatabaseSync, owner: Owner) {
  db.exec(`CREATE TABLE IF NOT EXISTS relay_users (
    id TEXT PRIMARY KEY, profile TEXT UNIQUE NOT NULL, username TEXT UNIQUE NOT NULL,
    salt TEXT NOT NULL, verifier TEXT NOT NULL, created INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS relay_host_owners (host TEXT PRIMARY KEY, user_id TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS relay_hosts_by_user ON relay_host_owners(user_id);`)
  const byName = db.prepare('SELECT * FROM relay_users WHERE username=? AND disabled=0')
  const byId = db.prepare('SELECT * FROM relay_users WHERE id=? AND disabled=0')
  const create = db.prepare(`INSERT INTO relay_users(id, profile, username, salt, verifier, created)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING`)
  const bind = db.prepare(`INSERT INTO relay_host_owners(host, user_id)
    SELECT ?, ? WHERE ? OR (SELECT count(*) FROM relay_host_owners WHERE user_id=?) < 5
    ON CONFLICT(host) DO NOTHING`)
  const owns = db.prepare('SELECT 1 FROM relay_host_owners WHERE host=? AND user_id=?')
  const founder = { userId: owner.userId, cloudProfileId: owner.profileId, email: owner.email }
  const dummySalt = randomBytes(16).toString('base64url')
  let running = 0

  // Bound scrypt allocations independently of the reverse proxy and libuv pool size.
  async function limited<T>(run: () => Promise<T>): Promise<T | 'busy'> {
    if (running >= 2) {
      return 'busy'
    }
    running++
    try {
      return await run()
    } finally {
      running--
    }
  }

  return {
    find(id: unknown): RelayIdentity | null {
      if (id === owner.userId) {
        return founder
      }
      if (typeof id !== 'string') {
        return null
      }
      const row = byId.get(id)
      return row ? identity(rowSchema.parse(row)) : null
    },
    register(name: string, password: string, confirmation: string) {
      const parsed = usernameSchema.safeParse(name)
      if (!parsed.success || reserved.has(parsed.data)) {
        return 'username'
      }
      if (password.length < 12 || password.length > 128 || !password.trim()) {
        return 'password'
      }
      if (password !== confirmation) {
        return 'confirmation'
      }
      return limited(async () => {
        const salt = randomBytes(16).toString('base64url')
        const hash = await derive(password, salt)
        const result = create.run(
          randomUUID(),
          randomUUID(),
          parsed.data,
          salt,
          hash.toString('base64url'),
          Date.now()
        )
        return result.changes ? ('created' as const) : ('unavailable' as const)
      })
    },
    login(name: string, password: string) {
      const username = name.trim().toLowerCase()
      if (username === owner.email.toLowerCase()) {
        const hash = createHash('sha256').update(password).digest('base64url')
        return timingSafeEqual(Buffer.from(hash), Buffer.from(owner.passwordHash)) ? founder : null
      }
      if (password.length > 128) {
        return null
      }
      return limited(async () => {
        const raw = byName.get(username)
        const row = raw ? rowSchema.parse(raw) : null
        const hash = await derive(password, row?.salt ?? dummySalt)
        return row && timingSafeEqual(hash, Buffer.from(row.verifier, 'base64url'))
          ? identity(row)
          : null
      })
    },
    claimHost(host: string, userId: string) {
      if (owns.get(host, userId)) {
        return true
      }
      return Boolean(bind.run(host, userId, userId === owner.userId ? 1 : 0, userId).changes)
    }
  }
}
