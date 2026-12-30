import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { decodeJwt } from 'jose'
import { expect, it } from 'vitest'
import { createDesktopAuth } from './desktop-auth.js'
import { relaySessions } from './relay-sessions.js'

it('migrates existing desktop sessions only to the installation owner', () => {
  const db = new DatabaseSync(':memory:')
  const owner = { userId: 'owner', cloudProfileId: 'profile', email: 'admin@example.org' }
  const find = (id: unknown) => (id === 'owner' ? owner : null)
  try {
    db.exec(
      'CREATE TABLE sessions (refresh TEXT PRIMARY KEY, access TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, deadline INTEGER NOT NULL)'
    )
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(
      'retired',
      createHash('sha256').update('old').digest('base64url'),
      Date.now() + 60000,
      Date.now() + 60000
    )
    const store = relaySessions(db, owner.userId, find)
    expect(store.lookup('old')).toEqual(owner)
    const refreshed = relaySessions(db, 'other', find)
    expect(refreshed.lookup('old')).toEqual(owner)
  } finally {
    db.close()
  }
})

function fixture(registration = false) {
  const digest = (value: string) => createHash('sha256').update(value).digest('base64url')
  const origin = 'https://relay.example.org'
  const email = 'admin@example.org'
  const password = randomUUID()
  const db = new DatabaseSync(':memory:')
  const app = createDesktopAuth(
    {
      origin,
      email,
      passwordHash: digest(password),
      userId: randomUUID(),
      profileId: randomUUID(),
      signingKey: generateKeyPairSync('ec', { namedCurve: 'P-256' })
        .privateKey.export({ type: 'pkcs8', format: 'pem' })
        .toString()
    },
    db,
    registration
  )
  const verifier = digest('desktop')
  const params = {
    nonce: digest('nonce'),
    state: digest('state'),
    redirectUri: 'http://127.0.0.1:8383/auth/callback',
    localProfileId: 'default'
  }
  const query = new URLSearchParams({
    client_id: 'mio-desktop',
    response_type: 'code',
    redirect_uri: params.redirectUri,
    local_profile_id: params.localProfileId,
    state: params.state,
    nonce: params.nonce,
    code_challenge_method: 'S256',
    code_challenge: digest(verifier)
  })
  async function authorize(username = email, pass = password) {
    const response = await app.request('/v1/desktop/auth/authorize?' + query.toString(), {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ email: username, password: pass })
    })
    expect(response.status).toBe(303)
    return new URL(response.headers.get('location') ?? '').searchParams.get('code')
  }
  async function redeem(code: string | null, codeVerifier: string) {
    const response = await app.request('/v1/desktop/auth/session', {
      method: 'POST',
      body: JSON.stringify({ ...params, code, codeVerifier })
    })
    return response
  }
  return { db, app, authorize, redeem, verifier, digest, origin }
}

it('binds the one-time desktop code to the initiating PKCE verifier', async () => {
  const { db, authorize, redeem, digest, verifier } = fixture()
  try {
    expect((await redeem(await authorize(), digest('different'))).status).toBe(401)
    const code = await authorize()
    expect((await redeem(code, verifier)).status).toBe(200)
    expect((await redeem(code, verifier)).status).toBe(401)
  } finally {
    db.close()
  }
})

it('keeps registered principals distinct through rotation and refuses another account’s host', async () => {
  const { db, app, authorize, redeem, verifier, origin } = fixture(true)
  const password = randomUUID()
  function register(username: string, source = origin) {
    return app.request('/register', {
      method: 'POST',
      headers: { origin: source },
      body: new URLSearchParams({ username, password, confirmation: password })
    })
  }
  type Session = {
    accessToken: string
    refreshToken: string
    cloud: { userId: string; cloudProfileId: string; displayName: string }
  }
  async function login(username: string) {
    const res = await redeem(await authorize(username, password), verifier)
    expect(res.status).toBe(200)
    return (await res.json()) as Session
  }
  function claim(accessToken: string) {
    const host = Buffer.alloc(32, 7)
    return app.request('/v1/desktop/auth/relay-token', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({
        relayHostId: createHash('sha256').update(host).digest('base64url').slice(0, 16),
        hostPublicKeyB64: host.toString('base64')
      })
    })
  }
  try {
    expect((await register('alice', 'https://other.example.org')).status).toBe(403)
    expect((await register('Alice')).status).toBe(303)
    expect((await register('alice')).status).toBe(409)
    expect((await register('bobbie')).status).toBe(303)
    const alice = await login('alice')
    const bob = await login('bobbie')
    expect(alice.cloud.userId).not.toBe(bob.cloud.userId)
    expect(alice.cloud.cloudProfileId).not.toBe(bob.cloud.cloudProfileId)
    const rotated = await app.request('/v1/desktop/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: alice.refreshToken })
    })
    const session = (await rotated.json()) as Session
    expect(session.cloud).toEqual(alice.cloud)
    expect((await claim(alice.accessToken)).status).toBe(401)
    const issued = await claim(session.accessToken)
    expect(issued.status).toBe(200)
    expect(decodeJwt(((await issued.json()) as { relayToken: string }).relayToken)).toMatchObject({
      sub: alice.cloud.userId,
      prof: alice.cloud.cloudProfileId
    })
    expect((await claim(bob.accessToken)).status).toBe(403)
  } finally {
    db.close()
  }
})
