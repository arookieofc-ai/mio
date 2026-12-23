import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ManagedDataAccountService } from '../../managed-data-accounts/service'
import { importMagpieDataAccounts } from './magpie-login-source'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mio-magpie-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('keeps plugin slots private, preserves the active profile and deduplicates simultaneous imports', async () => {
  const storage = join(root, 'managed')
  const service = new ManagedDataAccountService(storage)
  const previous = await service.saveOpenCodeProvider({
    label: 'Existing',
    baseUrl: 'https://example.test/v1',
    models: ['test'],
    apiKey: 'example'
  })
  await writeFile(
    join(root, 'logins.json'),
    JSON.stringify([
      { id: 'first', agent: 'plugin:demo', home: 'demo', user: 'First' },
      {
        id: 'second',
        agent: 'plugin:demo',
        home: 'demo#2',
        user: 'Second',
        lapsed: 'private-error'
      },
      { id: 'third', agent: 'plugin:devin', home: 'devin', user: 'Third' },
      { id: 'wrong', agent: 'plugin:demo', home: 'other', user: 'Invalid' },
      { id: 'missing', agent: 'plugin:demo', user: 'Missing' },
      { id: 'hidden', agent: 'plugin:demo', home: 'demo', user: 'Removed', hidden: 'removed' }
    ])
  )
  const oauth = {
    type: 'oauth',
    access: 'private-access',
    refresh: 'private-refresh',
    expires: 123
  }
  const api = { type: 'api', key: 'private-key' }
  await writeFile(
    join(root, 'plugin-auth.json'),
    JSON.stringify({
      demo: oauth,
      'demo#2': api,
      other: api,
      devin: { type: 'api', key: 'devin-session-token$private-session' }
    })
  )
  const other = new ManagedDataAccountService(storage)
  const batches = await Promise.all(
    [service, other].map((instance) => importMagpieDataAccounts(instance, root))
  )
  const statuses = batches.flatMap((batch) => batch.items.map((item) => item.status)).sort()
  expect(statuses).toEqual([
    'failed',
    'failed',
    'failed',
    'failed',
    'ignored',
    'ignored',
    'imported',
    'imported',
    'imported',
    'skipped',
    'skipped',
    'skipped'
  ])
  const saved = service.list('opencode')
  const devin = service.list('devin')
  expect(saved.activeAccountId).toBe(previous.activeAccountId)
  expect(devin.activeAccountId).toBeNull()
  expect(saved.accounts).toHaveLength(3)
  expect(devin.accounts).toHaveLength(1)
  const [, first, second] = saved.accounts
  expect(first.credentialKind).toBe('oauth')
  expect(second).toMatchObject({ credentialKind: 'api', needsSignIn: true })
  const readAuth = async (id: string) =>
    JSON.parse(
      await readFile(join(storage, 'opencode', id, 'data', 'opencode', 'auth.json'), 'utf8')
    )
  expect(await readAuth(first.id)).toEqual({ demo: oauth })
  expect(await readAuth(second.id)).toEqual({ demo: api })
  const credentials = await readFile(
    join(storage, 'devin', devin.accounts[0].id, 'data', 'devin', 'credentials.toml'),
    'utf8'
  )
  expect(parse(credentials)).toEqual({ windsurf_api_key: 'devin-session-token$private-session' })
  expect(JSON.stringify({ batches, saved, devin })).not.toContain('private-')
})

it('previews only the chosen credential type and rechecks selection against the current slot before saving', async () => {
  const service = new ManagedDataAccountService(join(root, 'managed'))
  const login = {
    type: 'oauth',
    access: 'private-access',
    refresh: 'private-refresh',
    expires: 100
  }
  const key = { type: 'api', key: 'private-key' }
  await writeFile(
    join(root, 'logins.json'),
    JSON.stringify([
      { agent: 'plugin:grok', user: 'First', home: 'grok' },
      { agent: 'plugin:grok', user: 'Second', home: 'grok#2' },
      { agent: 'plugin:grok', user: 'Key', home: 'grok#3' },
      { agent: 'plugin:devin', user: 'Session', home: 'devin' }
    ])
  )
  const slots = {
    grok: login,
    'grok#2': login,
    'grok#3': key,
    devin: { type: 'api', key: 'devin-session-token$private-token' }
  }
  const path = join(root, 'plugin-auth.json')
  await writeFile(path, JSON.stringify(slots))
  const preview = () =>
    importMagpieDataAccounts(service, root, { category: 'login', selection: { mode: 'preview' } })
  const { items } = await preview()
  expect(items.map((item) => item.label)).toEqual(['First', 'Second', 'Session'])
  expect(JSON.stringify(items)).not.toContain('private-')
  expect(service.list('opencode').accounts).toEqual([])
  expect(service.list('devin').accounts).toEqual([])
  const api = await importMagpieDataAccounts(service, root, {
    category: 'api',
    selection: { mode: 'preview' }
  })
  expect(api.items.map((item) => item.label)).toEqual(['Key'])
  await writeFile(path, JSON.stringify({ ...slots, grok: key }))
  await importMagpieDataAccounts(service, root, {
    category: 'login',
    selection: { mode: 'import', ids: items.slice(0, 2).map((item) => item.id) }
  })
  expect(service.list('opencode').accounts.map((entry) => entry.label)).toEqual(['Second'])
  expect(service.list('opencode').activeAccountId).toBeNull()
  expect(service.list('devin').accounts).toEqual([])
  expect((await preview()).items.map((item) => item.status)).toEqual(['skipped', 'available'])
})

it('renews a lapsed Magpie login without changing its profile, other credentials or the active account', async () => {
  const storage = join(root, 'managed')
  const service = new ManagedDataAccountService(storage)
  const login = { agent: 'plugin:grok', user: 'Demo', home: 'grok' }
  const file = join(root, 'logins.json')
  const auth = join(root, 'plugin-auth.json')
  const before = { type: 'oauth', access: 'test-old', refresh: 'test-refresh', expires: 100 }
  await writeFile(file, JSON.stringify([{ ...login, lapsed: true }]))
  await writeFile(auth, JSON.stringify({ grok: before }))
  await importMagpieDataAccounts(service, root)
  const [saved] = service.list('opencode').accounts
  await expect(service.select('opencode', saved.id)).rejects.toThrow('Sign in again')
  const profile = join(storage, 'opencode', saved.id, 'data', 'opencode', 'auth.json')
  const other = { type: 'api', key: 'test-sibling' }
  await writeFile(profile, JSON.stringify({ grok: before, other }))
  await writeFile(file, JSON.stringify([login]))
  await writeFile(auth, JSON.stringify({ grok: { ...before, access: 'test-current' } }))
  const { items } = await importMagpieDataAccounts(service, root, {
    category: 'login',
    selection: { mode: 'preview' }
  })
  expect(items[0].status).toBe('available')
  expect(JSON.parse(await readFile(profile, 'utf8')).grok.access).toBe('test-old')
  const renew = () =>
    importMagpieDataAccounts(service, root, {
      category: 'login',
      selection: { mode: 'import', ids: [items[0].id] }
    })
  expect((await renew()).items[0].status).toBe('imported')
  expect((await renew()).items[0].status).toBe('skipped')
  expect(service.list('opencode')).toEqual({
    activeAccountId: null,
    accounts: [{ ...saved, needsSignIn: undefined }]
  })
  expect(JSON.parse(await readFile(profile, 'utf8'))).toEqual({
    grok: { ...before, access: 'test-current' },
    other
  })
})

it('recognizes older Magpie session references without reclassifying real keys or writing during preview', async () => {
  const storage = join(root, 'managed')
  const service = new ManagedDataAccountService(storage)
  for (const [index, key] of ['agy-host-default', 'test-api-key'].entries()) {
    await service.importMagpieAccount({
      provider: 'opencode',
      integration: 'agy-acp',
      sourceId: String(index).repeat(64),
      label: `Profile ${index}`,
      needsSignIn: false,
      credential: { type: 'api', key }
    })
  }
  const file = join(storage, 'opencode', 'accounts.json')
  const before = await readFile(file, 'utf8')
  const reopened = new ManagedDataAccountService(storage)
  const state = await reopened.listAfterMutations('opencode')
  expect(state.accounts.map((entry) => entry.credentialKind)).toEqual(['session', 'api'])
  expect(await readFile(file, 'utf8')).toBe(before)
})

it('saves Copilot and Gemini separately and leaves unrelated API providers out of the login import', async () => {
  const service = new ManagedDataAccountService(join(root, 'managed'))
  await writeFile(
    join(root, 'providers.json'),
    JSON.stringify([{ name: 'Other', apiKey: 'private-key' }])
  )
  await writeFile(
    join(root, 'logins.json'),
    JSON.stringify([
      { agent: 'copilot', user: 'Alice', auth: { oauth_token: 'private-copilot' } },
      {
        agent: 'gemini',
        user: 'Alice',
        auth: { access_token: 'private-google', refresh_token: 'private-refresh', expiry_date: 321 }
      },
      { agent: 'copilot', user: 'Ignored', auth: { type: 'api', key: 'private-api' } }
    ])
  )
  const batch = await importMagpieDataAccounts(service, root)
  expect(batch.items.map((row) => row.status)).toEqual(['imported', 'imported', 'ignored'])
  expect(service.list('opencode').accounts.map((account) => account.integrations)).toEqual([
    ['github-copilot'],
    ['google']
  ])
  expect(JSON.stringify(batch)).not.toContain('private-')
})
