import { createPrivateKey, createPublicKey } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { SignJWT } from 'jose'
import { z } from 'zod'
import { readBearer } from '../authentication/relay-token-verifier.js'
import { loginPage, registerPage, setupPage } from './login-page.js'
import { relayAccounts, type RelayIdentity } from './relay-accounts.js'
import { digest, relaySessions, secret } from './relay-sessions.js'

const token = z.string().regex(/^[\w-]{43}$/)
const profile = z.string().min(1).max(128)
const authorize = z.object({
  client_id: z.literal('mio-desktop'),
  response_type: z.literal('code'),
  code_challenge_method: z.literal('S256'),
  code_challenge: token,
  nonce: token,
  state: token,
  local_profile_id: profile,
  redirect_uri: z
    .string()
    .regex(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/auth\/callback$/)
    .refine((uri) => URL.canParse(uri))
})
const exchange = z.object({
  code: token,
  codeVerifier: token,
  state: token,
  nonce: token,
  redirectUri: z.string(),
  localProfileId: profile
})
const relayRequest = z.object({
  relayHostId: z.string().regex(/^[\w-]{16}$/),
  hostPublicKeyB64: z.string().regex(/^[A-Za-z0-9+/]{43}=$/)
})
const authPath = '/v1/desktop/auth'
export const accountSchema = z.object({
  origin: z
    .string()
    .url()
    .refine((value) => new URL(value).origin === value && value.startsWith('https://')),
  email: z.email(),
  passwordHash: token,
  userId: z.uuid(),
  profileId: z.uuid(),
  signingKey: z.string().min(1)
})

export function createDesktopAuth(
  account: z.infer<typeof accountSchema>,
  db: DatabaseSync,
  registration = false
) {
  const key = createPrivateKey(account.signingKey)
  const publicKey = createPublicKey(key).export({ format: 'jwk' })
  const kid = digest(JSON.stringify(publicKey)).slice(0, 16)
  const accounts = relayAccounts(db, account)
  const sessions = relaySessions(db, account.userId, accounts.find)
  const capabilities = { flags: { 'relay.use': true } }
  const codes = new Map<
    string,
    { request: z.infer<typeof authorize>; expires: number; userId: string }
  >()
  const app = new Hono<{ Variables: { cloud: RelayIdentity } }>()
  app.use('*', bodyLimit({ maxSize: 8192 }))
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'strict-origin')
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
    )
    await next()
  })
  app.get('/.well-known/jwks.json', (c) =>
    c.json({ keys: [{ ...publicKey, use: 'sig', alg: 'ES256', kid }] })
  )
  app.get('/', (c) => c.redirect(registration ? '/register' : '/setup'))
  app.get('/setup', (c) => c.html(setupPage(c.req.query('created') === '1')))
  app.get('/mobile-relay-origin', (c) => {
    c.header('Content-Disposition', 'attachment; filename="mobile-relay-origin"')
    return c.body(`${account.origin}\n`, 200, { 'Content-Type': 'application/octet-stream' })
  })
  const loginPath = `${authPath}/authorize`
  app.on(['GET', 'POST'], [loginPath, '/register'], async (c) => {
    const signup = c.req.path === '/register'
    if (signup && !registration) {
      return c.text('注册暂未开放。', 403)
    }
    const parsed = authorize.safeParse(c.req.query())
    if (!parsed.success && (!signup || c.req.query('client_id') !== undefined)) {
      return c.text('请从桌面端重新发起登录。', 400)
    }
    const query = parsed.success ? `?${new URLSearchParams(parsed.data).toString()}` : ''
    const safeQuery = query.replaceAll('&', '&amp;')
    const login = query ? loginPath + safeQuery : null
    const register = registration ? `/register${safeQuery}` : null
    if (c.req.method === 'GET') {
      return c.html(
        signup ? registerPage(login) : loginPage(register, false, c.req.query('created') === '1')
      )
    }
    if (
      c.req.header('origin') !== account.origin ||
      c.req.header('content-type')?.split(';')[0]?.trim() !== 'application/x-www-form-urlencoded'
    ) {
      return c.text('Invalid sign-in origin.', 403)
    }
    const form = new URLSearchParams(await c.req.text())
    const password = form.get('password') ?? ''
    if (signup) {
      const result = await accounts.register(
        form.get('username') ?? '',
        password,
        form.get('confirmation') ?? ''
      )
      if (result !== 'created') {
        return c.html(
          registerPage(login, result),
          result === 'busy' ? 429 : result === 'unavailable' ? 409 : 400
        )
      }
      return c.redirect(query ? `${loginPath + query}&created=1` : '/setup?created=1', 303)
    }
    if (!parsed.success) {
      return c.text('Invalid desktop sign-in request.', 400)
    }
    const user = await accounts.login(form.get('email') ?? '', password)
    if (user === 'busy') {
      return c.text('登录请求较多，请稍后重试。', 429)
    }
    if (!user) {
      return c.html(loginPage(register, true), 401)
    }
    for (const [id, entry] of codes) {
      if (entry.expires <= Date.now()) {
        codes.delete(id)
      }
    }
    if (codes.size >= 64) {
      return c.text('Try again in a minute.', 429)
    }
    const code = secret()
    codes.set(code, { userId: user.userId, request: parsed.data, expires: Date.now() + 60_000 })
    const url = new URL(parsed.data.redirect_uri)
    url.searchParams.set('code', code)
    url.searchParams.set('state', parsed.data.state)
    return c.redirect(url.toString(), 303)
  })
  app.post(`${authPath}/session`, async (c) => {
    const parsed = exchange.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    const body = parsed.data
    const entry = codes.get(body.code)
    codes.delete(body.code)
    const request = entry?.request
    if (
      !entry ||
      entry.expires <= Date.now() ||
      !request ||
      request.state !== body.state ||
      request.nonce !== body.nonce ||
      request.local_profile_id !== body.localProfileId ||
      request.redirect_uri !== body.redirectUri ||
      request.code_challenge !== digest(body.codeVerifier)
    ) {
      return c.json({ error: 'invalid_grant' }, 401)
    }
    const cloud = accounts.find(entry.userId)
    if (!cloud) {
      return c.json({ error: 'invalid_grant' }, 401)
    }
    return c.json({ ...sessions.issue(cloud), capabilities })
  })
  app.post(`${authPath}/refresh`, async (c) => {
    const body = z.object({ refreshToken: token }).safeParse(await c.req.json().catch(() => null))
    const pair = body.success && sessions.refresh(body.data.refreshToken)
    return pair
      ? c.json({ ...pair, capabilities })
      : c.json({ error: 'invalid_refresh_token' }, 401)
  })
  app.post(`${authPath}/logout`, async (c) => {
    const body = z.object({ refreshToken: token }).safeParse(await c.req.json().catch(() => null))
    if (body.success) {
      sessions.logout(body.data.refreshToken)
    }
    return c.json({ ok: true })
  })
  app.use(`${authPath}/*`, async (c, next) => {
    const bearer = readBearer(c.req.header('authorization'))
    const cloud = bearer && sessions.lookup(bearer)
    if (!cloud) {
      return c.json({ error: 'unauthorized' }, 401)
    }
    c.set('cloud', cloud)
    await next()
  })
  app.post(`${authPath}/capabilities`, (c) => c.json({ cloud: c.get('cloud'), capabilities }))
  app.post(`${authPath}/relay-token`, async (c) => {
    const parsed = relayRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    const { relayHostId, hostPublicKeyB64 } = parsed.data
    const bytes = Buffer.from(hostPublicKeyB64, 'base64')
    if (
      bytes.toString('base64') !== hostPublicKeyB64 ||
      digest(bytes).slice(0, 16) !== relayHostId
    ) {
      return c.json({ error: 'invalid_host' }, 400)
    }
    const cloud = c.get('cloud')
    if (!accounts.claimHost(relayHostId, cloud.userId)) {
      return c.json({ error: 'host_unavailable' }, 403)
    }
    const expiry = Math.floor(Date.now() / 1000) + 300
    const relayToken = await new SignJWT({
      prof: cloud.cloudProfileId,
      relayHostId,
      purpose: 'host-control'
    })
      .setProtectedHeader({ alg: 'ES256', kid })
      .setIssuer(account.origin)
      .setSubject(cloud.userId)
      .setAudience('mio-relay')
      .setIssuedAt()
      .setExpirationTime(expiry)
      .sign(key)
    return c.json({ relayToken, expiresAt: expiry * 1000 })
  })
  return app
}
