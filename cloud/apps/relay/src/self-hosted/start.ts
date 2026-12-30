import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { accountSchema, createDesktopAuth } from './desktop-auth.js'

process.umask(0o077)
const settings = accountSchema.extend({ assignmentKey: z.string().min(32) })
const file = 'relay-account.json'

if (process.argv[2] === 'init') {
  const password = randomBytes(24).toString('base64url')
  const config = settings.parse({
    origin: process.argv[3],
    email: process.argv[4],
    passwordHash: createHash('sha256').update(password).digest('base64url'),
    userId: randomUUID(),
    profileId: randomUUID(),
    signingKey: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      type: 'pkcs8',
      format: 'pem'
    }),
    assignmentKey: randomBytes(32).toString('base64url')
  })
  writeFileSync(file, JSON.stringify(config), { flag: 'wx', mode: 0o600 })
  writeFileSync('initial-login.txt', [config.origin, config.email, password, ''].join('\n'), {
    flag: 'wx',
    mode: 0o600
  })
  console.log('Save the credentials in initial-login.txt privately, then remove that file.')
} else {
  const account = settings.parse(JSON.parse(readFileSync(file, 'utf8')))
  const db = new DatabaseSync('sessions.sqlite')
  const auth = createDesktopAuth(account, db, process.env.MIO_RELAY_OPEN_REGISTRATION === '1')
  // Preserve hosts registered before the service supported multiple accounts.
  const relayDatabase = 'data/relay/mio-relay.sqlite'
  if (existsSync(relayDatabase)) {
    const relay = new DatabaseSync(relayDatabase, { readOnly: true })
    try {
      const hosts = relay.prepare(`SELECT relay_host_id FROM relay_assignments WHERE user_id=?
        UNION SELECT relay_host_id FROM relay_invites WHERE user_id=?
        UNION SELECT relay_host_id FROM relay_devices WHERE user_id=?`)
      const save = db.prepare(
        'INSERT INTO relay_host_owners(host,user_id) VALUES (?,?) ON CONFLICT(host) DO NOTHING'
      )
      for (const row of hosts.iterate(account.userId, account.userId, account.userId)) {
        if (typeof row.relay_host_id === 'string') {
          save.run(row.relay_host_id, account.userId)
        }
      }
    } finally {
      relay.close()
    }
  }
  serve({ fetch: auth.fetch, hostname: '127.0.0.1', port: 18787 })
  Object.assign(process.env, {
    PORT: '18788',
    MIO_RELAY_LOOPBACK_ONLY: '1',
    MIO_RELAY_ROLE: 'combined',
    MIO_RELAY_PUBLIC_URL: account.origin,
    MIO_RELAY_CELL_URL: account.origin,
    MIO_RELAY_AUTH_ISSUER: account.origin,
    MIO_RELAY_JWKS_URL: 'http://127.0.0.1:18787/.well-known/jwks.json',
    MIO_RELAY_ASSIGNMENT_SIGNING_KEY: account.assignmentKey,
    MIO_RELAY_ADMIN_AUDIENCE: account.origin,
    MIO_RELAY_DEPLOY_SERVICE_ACCOUNT: 'disabled@example.invalid',
    MIO_RELAY_REGIONAL_PLACEMENT_ENABLED: 'false'
  })
  await import('../index.js')
}
