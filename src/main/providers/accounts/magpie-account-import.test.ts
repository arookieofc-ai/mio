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
