import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { visibleDataAccounts } from '../../../shared/agent-accounts/managed-account-types'
import {
  ManagedDataAccountService,
  getManagedDataAccountService
} from '../../managed-data-accounts/service'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { DEVIN_LAUNCH_SPEC } from '../../devin/devin-acp-launch-spec'
import { applyManagedDataAccountEnvironment } from '../../managed-data-accounts/launch-environment'
import { importMagpieDataAccounts } from './magpie-login-source'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mio-magpie-'))
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

it('keeps legacy OpenCode sessions addressable after native attribution and native removal', async () => {
  const service = new ManagedDataAccountService(join(root, 'managed'))
  const source = { sourceId: 'e'.repeat(64), label: 'octocat', needsSignIn: false }
  await service.importMagpieAccount({
    ...source,
    provider: 'opencode',
    integration: 'github-copilot',
    credential: { type: 'oauth', access: 'test-access', refresh: 'test-refresh', expires: 100 }
  })
  const legacy = service.list('opencode').accounts[0]
  const roster = () =>
    visibleDataAccounts({ opencode: service.list('opencode'), copilot: service.list('copilot') })
  await service.select('opencode', legacy.id)
  const original = await service.launchEnvironment('opencode')
  await service.importMagpieAccount({ ...source, provider: 'copilot', needsSignIn: true })
  expect(roster().opencode?.accounts).toEqual([legacy])
  await service.select('opencode', null)
  expect(roster().opencode?.accounts).toEqual([])
  expect(service.transcriptEnvironment('opencode', legacy.id)).toEqual(original)
  await service.remove('copilot', service.list('copilot').accounts[0].id)
  expect(roster().opencode?.accounts).toEqual([legacy])
  const credentials = await readFile(join(original.XDG_DATA_HOME, 'opencode', 'auth.json'), 'utf8')
  expect(JSON.parse(credentials)['github-copilot'].access).toBe('test-access')
})

it('pins a Devin session to its login across switches and strips the Windows launch token from reused environments', async () => {
  setAppEnvironment({
    getPath: () => root,
    getAppPath: () => root,
    getVersion: () => '1',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  const service = getManagedDataAccountService()
  for (const label of ['a', 'b']) {
    await service.importMagpieAccount({
      provider: 'devin',
      sourceId: label.repeat(64),
      label,
      sessionToken: `devin-session-token$private-${label}`,
      needsSignIn: false
    })
  }
  const [first, second] = service.list('devin').accounts
  await service.select('devin', first.id)
  const binding = DEVIN_LAUNCH_SPEC.account
  const pin = await binding.resolve({ launchEnv: {}, stateDirectory: root })
  await service.select('devin', second.id)
  const old = await binding.environment(pin, { Windsurf_Api_Key: 'ambient' })
  const pane: Record<string, string> = { Windsurf_Api_Key: 'ambient' }
  await applyManagedDataAccountEnvironment(pane, { launchAgent: 'devin' })
  const path = (id: string) => join(root, 'managed-data-accounts', 'devin', id, 'data')
  expect(pane.XDG_DATA_HOME).toBe(path(second.id))
  expect(JSON.stringify([pin, pane.MIO_DATA_ACCOUNT_ORIGINAL_ENV])).not.toContain('private-')
  if (process.platform === 'win32') {
    expect(old.WINDSURF_API_KEY).toBe('devin-session-token$private-a')
    expect(old.DEVIN_SESSIONS_DIR).toBe(join(path(first.id), 'devin', 'cli'))
    expect(pane.WINDSURF_API_KEY).toBe('devin-session-token$private-b')
    expect(pane.Windsurf_Api_Key).toBeUndefined()
    expect(pane.DEVIN_SESSIONS_DIR).toBe(join(path(second.id), 'devin', 'cli'))
  } else {
    expect(old.XDG_DATA_HOME).toBe(path(first.id))
    expect(pane.WINDSURF_API_KEY).toBeUndefined()
  }
  service.restoreOriginalEnvironment(pane)
  expect(JSON.stringify(pane)).not.toContain('private-')
  expect(pane.DEVIN_SESSIONS_DIR).toBeUndefined()
  await service.remove('devin', first.id)
  await expect(async () => {
    const env = await binding.environment(pin, {})
    DEVIN_LAUNCH_SPEC.scrubEnvironment?.(env, {})
  }).rejects.toThrow('Managed account not found')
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
  expect(service.list('grok').accounts).toMatchObject([{ label: 'Second', needsSignIn: true }])
  expect(service.list('opencode').accounts).toEqual([])
  expect(service.list('opencode').activeAccountId).toBeNull()
  expect(service.list('devin').accounts).toEqual([])
  expect((await preview()).items.map((item) => item.status)).toEqual(['skipped', 'available'])
})

it('renews a lapsed Magpie login without changing its profile, other credentials or the active account', async () => {
  const storage = join(root, 'managed')
  const service = new ManagedDataAccountService(storage)
  const login = { agent: 'plugin:demo', user: 'Demo', home: 'demo' }
  const file = join(root, 'logins.json')
  const auth = join(root, 'plugin-auth.json')
  const before = { type: 'oauth', access: 'test-old', refresh: 'test-refresh', expires: 100 }
  await writeFile(file, JSON.stringify([{ ...login, lapsed: true }]))
  await writeFile(auth, JSON.stringify({ demo: before }))
  await importMagpieDataAccounts(service, root)
  const [saved] = service.list('opencode').accounts
  await expect(service.select('opencode', saved.id)).rejects.toThrow('Sign in again')
  const profile = join(storage, 'opencode', saved.id, 'data', 'opencode', 'auth.json')
  const other = { type: 'api', key: 'test-sibling' }
  await writeFile(profile, JSON.stringify({ demo: before, other }))
  await writeFile(file, JSON.stringify([login]))
  await writeFile(auth, JSON.stringify({ demo: { ...before, access: 'test-current' } }))
  const { items } = await importMagpieDataAccounts(service, root, {
    category: 'login',
    selection: { mode: 'preview' }
  })
  expect(items[0].status).toBe('available')
  expect(JSON.parse(await readFile(profile, 'utf8')).demo.access).toBe('test-old')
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
    demo: { ...before, access: 'test-current' },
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
  expect(service.list('opencode').accounts).toEqual([])
  expect(service.list('gemini').accounts).toMatchObject([
    { label: 'Alice', credentialKind: 'oauth' }
  ])
  const [copilot] = service.list('copilot').accounts
  expect(copilot.needsSignIn).toBe(true)
  await expect(service.select('copilot', copilot.id)).rejects.toThrow('Sign in again')
  const config = join(root, 'config.json')
  await writeFile(config, JSON.stringify({ lastLoggedInUser: { login: 'Bob' } }))
  const signal = new AbortController().signal
  await expect(service.saveNativeLogin('copilot', root, signal, copilot.id)).rejects.toThrow(
    'identity'
  )
  await writeFile(config, JSON.stringify({ lastLoggedInUser: { login: 'Alice' } }))
  const renewed = await service.saveNativeLogin('copilot', root, signal, copilot.id)
  expect(renewed.accounts).toHaveLength(1)
  expect(renewed.accounts[0].id).toBe(copilot.id)
  expect(renewed.accounts[0].needsSignIn).toBeUndefined()
  expect(renewed.activeAccountId).toBeNull()
  expect(JSON.stringify(batch)).not.toContain('private-')
})

it('imports only the matching Grok home, never the path or a sibling API key as OAuth', async () => {
  vi.stubEnv('XDG_CONFIG_HOME', root)
  const directory = join(root, 'opencode-grok-auth', 'first')
  await mkdir(directory, { recursive: true })
  const valid = { 'https://auth.x.ai': { user_id: 'user-a', key: 'private-grok' } }
  await writeFile(
    join(directory, 'auth.json'),
    JSON.stringify({ ...valid, api: { key: 'private-key' } })
  )
  await writeFile(join(root, 'auth.json'), JSON.stringify(valid))
  const slot = {
    type: 'oauth',
    access: 'private-old',
    refresh: directory,
    accountId: 'user-a',
    expires: 0
  }
  const slots = {
    grok: slot,
    'grok#2': { ...slot, accountId: 'user-b' },
    'grok#3': { ...slot, refresh: root },
    devin: { type: 'api', key: 'cog_private-key' }
  }
  await writeFile(join(root, 'plugin-auth.json'), JSON.stringify(slots))
  await writeFile(
    join(root, 'logins.json'),
    JSON.stringify(
      Object.keys(slots).map((home) => ({
        agent: `plugin:${home.split('#')[0]}`,
        home,
        user: home
      }))
    )
  )
  await writeFile(
    join(root, 'opencode-account.json'),
    JSON.stringify({
      email: 'user@example.com',
      access: 'private-console',
      refresh: 'private-refresh'
    })
  )
  const service = new ManagedDataAccountService(join(root, 'profiles'))
  const batch = await importMagpieDataAccounts(service, root)
  expect(batch.items.map((item) => [item.destination, item.kind, item.needsSignIn])).toEqual([
    ['grok', 'login', false],
    ['grok', 'login', true],
    ['grok', 'login', true],
    ['devin', 'plugin-key', false],
    ['opencode', 'login', true]
  ])
  expect(JSON.stringify(batch)).not.toContain('private-')
  expect(service.list('devin').accounts[0].credentialKind).toBe('api')
  const state = service.list('grok')
  expect(state.activeAccountId).toBeNull()
  await service.select('grok', state.accounts[0].id)
  const env = await service.launchEnvironment('grok')
  expect(JSON.parse(await readFile(join(env.GROK_HOME, 'auth.json'), 'utf8'))).toEqual(valid)
  await expect(service.select('grok', state.accounts[1].id)).rejects.toThrow('Sign in again')
  expect(
    (await importMagpieDataAccounts(service, root)).items.every((item) => item.status === 'skipped')
  ).toBe(true)
  const pending = state.accounts[1].id
  const signal = new AbortController().signal
  await expect(service.saveNativeLogin('grok', root, signal, pending)).rejects.toThrow('identity')
  await writeFile(
    join(root, 'auth.json'),
    JSON.stringify({
      'https://auth.x.ai': { user_id: 'user-b', email: 'new@example.com', key: 'private-other' }
    })
  )
  const renewed = await service.saveNativeLogin('grok', root, signal, pending)
  expect(renewed.activeAccountId).toBe(state.accounts[0].id)
  expect(renewed.accounts[1].needsSignIn).toBeUndefined()
  expect(renewed.accounts[1].label).toBe('new@example.com')
})
