import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bindNativeCliHome } from '../../shared/agent-launch/environment/native-cli-account-environment'
import { importMagpieDataAccounts } from '../providers/accounts/magpie-login-source'
import { parseNativeCliPrompt } from './native-cli-sign-in'
import { ManagedDataAccountService } from './service'
import { ManagedDataAccountStateFile } from './managed-data-account-state-file'
import SyncDatabase, { isSqliteAvailable } from '../sqlite/sync-database'
import {
  readGeminiCredentials,
  saveGeminiCredentials
} from '../rate-limits/providers/gemini/gemini-oauth-sources'

vi.mock('../foreign-sqlite-readers/foreign-sqlite-reader-spawn', async () => {
  const { ForeignSqliteReaderClient } =
    await import('../foreign-sqlite-readers/foreign-sqlite-reader-client')
  const { handleForeignSqliteReaderRequest } =
    await import('../foreign-sqlite-readers/foreign-sqlite-reader-dispatch')
  const { inProcessWorker } = await import('../worker-threads/in-process-worker.test-fixture')
  const worker = inProcessWorker(handleForeignSqliteReaderRequest)
  const client = new ForeignSqliteReaderClient({ workerFactory: worker.factory })
  return { captureOpenCodeAccount: client.captureOpenCodeAccount.bind(client) }
})

let root: string
let accounts: ManagedDataAccountService
const signal = new AbortController().signal

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mio-native-account-'))
  accounts = new ManagedDataAccountService(join(root, 'profiles'))
  await accounts.listAfterMutations('grok')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it('requires the original Google identity and prevents late usage refreshes from replacing newer tokens', async () => {
  const label = 'alice@example.com'
  await accounts.importMagpieAccount({
    sourceId: 'b'.repeat(64),
    label,
    provider: 'gemini',
    needsSignIn: true
  })
  const id = accounts.list('gemini').accounts[0].id
  const folder = join(root, '.gemini')
  mkdirSync(folder)
  writeFileSync(join(folder, 'oauth_creds.json'), JSON.stringify({ refresh_token: 'first' }))
  const identity = join(folder, 'google_accounts.json')
  writeFileSync(identity, JSON.stringify({ active: 'other@example.com' }))
  await expect(accounts.add('gemini', root, label, id)).rejects.toThrow('original Gemini account')
  await expect(accounts.select('gemini', id)).rejects.toThrow('Sign in again')
  writeFileSync(identity, JSON.stringify({ active: 'Alice@example.com' }))
  await accounts.add('gemini', root, label, id)
  await accounts.select('gemini', id)
  const { GEMINI_CLI_HOME } = await accounts.launchEnvironment('gemini')
  const file = join(GEMINI_CLI_HOME, '.gemini', 'oauth_creds.json')
  const expected = { access_token: '', refresh_token: 'first', expiry_date: 0 }
  expect(await readGeminiCredentials(file)).toEqual(expected)
  const rotated = { access_token: 'new', refresh_token: 'second', expiry_date: 456 }
  await saveGeminiCredentials(rotated, file, expected)
  await expect(saveGeminiCredentials(expected, file, expected)).rejects.toThrow('changed')
  expect(await readGeminiCredentials(file)).toEqual(rotated)
})

it.skipIf(!isSqliteAvailable())(
  'only reconnects the intended active OpenCode Console identity in an empty conversation store',
  async () => {
    const label = 'alice@example.com'
    await accounts.importMagpieAccount({
      sourceId: 'c'.repeat(64),
      label,
      provider: 'opencode',
      integration: 'opencode',
      console: true,
      needsSignIn: true
    })
    const id = accounts.list('opencode').accounts[0].id
    mkdirSync(join(root, 'opencode'))
    const source = new SyncDatabase(join(root, 'opencode', 'opencode.db'))
    try {
      source.exec(`
      CREATE TABLE session (id TEXT);
      CREATE TABLE account (id TEXT, email TEXT, access_token TEXT, refresh_token TEXT);
      CREATE TABLE account_state (active_account_id TEXT);
      INSERT INTO account VALUES ('one','wrong@example.com','test-access','test-refresh');
      INSERT INTO account_state VALUES ('one');
    `)
      await expect(accounts.add('opencode', root, label, id)).rejects.toThrow(
        'original OpenCode Console'
      )
      source.exec(
        "UPDATE account SET email = 'alice@example.com'; INSERT INTO session VALUES ('existing')"
      )
      await expect(accounts.add('opencode', root, label, id)).rejects.toThrow('conversation')
      await expect(accounts.select('opencode', id)).rejects.toThrow('Sign in again')
      source.exec('DELETE FROM session')
      const profile = join(accounts.transcriptEnvironment('opencode', id).XDG_DATA_HOME, 'opencode')
      mkdirSync(profile, { recursive: true })
      const existing = join(profile, 'opencode.db')
      writeFileSync(existing, 'existing conversation data')
      await expect(accounts.add('opencode', root, label, id)).rejects.toThrow()
      expect(readFileSync(existing, 'utf8')).toBe('existing conversation data')
      rmSync(profile, { recursive: true })
      const interrupted = vi
        .spyOn(ManagedDataAccountStateFile.prototype, 'persist')
        .mockImplementationOnce(() => {
          throw new Error('Unable to publish account metadata')
        })
      try {
        await expect(accounts.add('opencode', root, label, id)).rejects.toThrow(
          'publish account metadata'
        )
        await expect(accounts.select('opencode', id)).rejects.toThrow('Sign in again')
      } finally {
        interrupted.mockRestore()
      }
      const state = await accounts.add('opencode', root, label, id)
      expect(state.activeAccountId).toBeNull()
      await accounts.select('opencode', id)
      const env = await accounts.launchEnvironment('opencode')
      const saved = new SyncDatabase(join(env.XDG_DATA_HOME, 'opencode', 'opencode.db'), {
        readonly: true
      })
      try {
        expect(saved.prepare('SELECT email FROM account').get()?.email).toBe(label)
      } finally {
        saved.close()
      }
    } finally {
      source.close()
    }
  }
)

it.skipIf(!isSqliteAvailable())(
  'binds a Console device login to the imported organization even with the same email',
  async () => {
    const label = 'alice@example.com'
    const server = 'https://example.test/console'
    writeFileSync(
      join(root, 'opencode-account.json'),
      JSON.stringify({
        server,
        accountId: 'user1',
        orgId: 'team1',
        email: label,
        access: 'test-only'
      })
    )
    await importMagpieDataAccounts(accounts, root)
    const id = accounts.list('opencode').accounts[0].id
    mkdirSync(join(root, 'opencode'))
    const source = new SyncDatabase(join(root, 'opencode', 'opencode.db'))
    try {
      source.exec(
        'CREATE TABLE session (id TEXT); CREATE TABLE credential(integration_id TEXT, value TEXT)'
      )
      const device = (orgID: string) =>
        JSON.stringify({
          type: 'oauth',
          access: 'access',
          refresh: 'refresh',
          expires: 100,
          metadata: { server, accountID: 'user1', orgID, email: label }
        })
      source.prepare("INSERT INTO credential VALUES ('opencode',?)").run(device('other'))
      await expect(accounts.add('opencode', root, label, id)).rejects.toThrow(
        'original OpenCode Console'
      )
      source.prepare('UPDATE credential SET value = ?').run(device('team1'))
      const result = await accounts.add('opencode', root, label, id)
      expect(result.accounts[0].needsSignIn).toBeUndefined()
    } finally {
      source.close()
    }
  }
)

it('deduplicates refreshed Grok logins without sharing credentials or retargeting existing sessions', async () => {
  const login = async (user: string, key: string) => {
    writeFileSync(
      join(root, 'auth.json'),
      JSON.stringify({
        'https://auth.x.ai': { key, user_id: user, email: `${user}@example.com` }
      })
    )
    await accounts.saveNativeLogin('grok', root, signal)
    return (await accounts.launchEnvironment('grok')).GROK_HOME
  }
  const first = await login('alice', 'first-secret')
  const second = await login('bob', 'second-secret')
  expect(second).not.toBe(first)
  expect(await login('alice', 'refreshed-secret')).toBe(first)
  const state = accounts.list('grok')
  expect(state.accounts.map((entry) => entry.label)).toEqual([
    'alice@example.com',
    'bob@example.com'
  ])
  expect(JSON.stringify(state)).not.toContain('secret')
  expect(readFileSync(join(first, 'auth.json'), 'utf8')).toContain('refreshed-secret')
  expect(readFileSync(join(second, 'auth.json'), 'utf8')).toContain('second-secret')
  await accounts.select('grok', state.accounts[1].id)
  expect(accounts.activeCliHome('grok')).toBe(second)
  expect(accounts.isManagedCliHome('grok', first)).toBe(true)
  await accounts.remove('grok', state.accounts[0].id)
  expect(() => accounts.isManagedCliHome('grok', first)).toThrow()
  await accounts.select('grok', null)
  expect(await accounts.launchEnvironment('grok')).toEqual({})
})

it('keeps an API key and cancelled sign-in out of the native login roster', async () => {
  writeFileSync(
    join(root, 'auth.json'),
    JSON.stringify({ api: { key: 'api-key', email: 'api@example.com' } })
  )
  await expect(accounts.saveNativeLogin('grok', root, signal)).rejects.toThrow()
  writeFileSync(join(root, 'config.json'), '{"lastLoggedInUser":{"login":"octocat"}}')
  await expect(accounts.saveNativeLogin('copilot', root, AbortSignal.abort())).rejects.toThrow()
  expect(accounts.list('grok')).toEqual({ accounts: [], activeAccountId: null })
  expect(accounts.list('copilot')).toEqual({ accounts: [], activeAccountId: null })
})

it('saves only the OAuth session when Grok provides no email alongside a separate API profile', async () => {
  const session = { key: 'opaque-session-secret', oidc_issuer: 'https://cursor.com' }
  writeFileSync(
    join(root, 'auth.json'),
    JSON.stringify({
      api: { key: 'separate-api-secret' },
      'cursor::session': session
    })
  )
  await accounts.saveNativeLogin('grok', root, signal)
  const state = await accounts.saveNativeLogin('grok', root, signal)
  expect(state.accounts).toHaveLength(1)
  expect(JSON.stringify(state)).not.toContain('secret')
  const { GROK_HOME } = await accounts.launchEnvironment('grok')
  expect(JSON.parse(readFileSync(join(GROK_HOME, 'auth.json'), 'utf8'))).toEqual({
    'cursor::session': session
  })
})

it('keeps Copilot keychain references private and removes environment credentials only for the selected profile', async () => {
  writeFileSync(
    join(root, 'config.json'),
    '{ // CLI state\n "lastLoggedInUser":{"login":"Octocat","host":"https://github.com"}, }'
  )
  const state = await accounts.saveNativeLogin('copilot', root, signal)
  expect(state.accounts[0].label).toBe('Octocat')
  const home = (await accounts.launchEnvironment('copilot')).COPILOT_HOME
  const env: Record<string, string> = {
    Copilot_Home: 'other',
    Gh_Token: 'private-token',
    GITHUB_TOKEN: 'private-token',
    XDG_DATA_HOME: 'data'
  }
  bindNativeCliHome(env, 'copilot', home, true)
  expect(env.COPILOT_HOME).toBe(home)
  expect(JSON.stringify(env)).not.toContain('private-token')
  accounts.restoreOriginalEnvironment(env)
  expect(env).toEqual({ COPILOT_HOME: 'other', XDG_DATA_HOME: 'data' })
})

it('refreshes a Copilot login without resetting trust or keeping a stale file token', async () => {
  const source = join(root, 'config.json')
  writeFileSync(
    source,
    '{ "last_logged_in_user": {"login":"octocat"}, "copilot_tokens": {"octocat":"obsolete"} }'
  )
  const first = await accounts.saveNativeLogin('copilot', root, signal)
  const profile = join((await accounts.launchEnvironment('copilot')).COPILOT_HOME, 'config.json')
  const config = readFileSync(profile, 'utf8')
  writeFileSync(profile, config.replace('{', '{ // user setting\n "trustedFolders": ["project"],'))
  writeFileSync(source, '{"lastLoggedInUser":{"login":"Octocat"}}')
  const refreshed = await accounts.saveNativeLogin('copilot', root, signal)
  expect(refreshed.activeAccountId).toBe(first.activeAccountId)
  expect(refreshed.accounts.map((account) => account.label)).toEqual(['Octocat'])
  const saved = readFileSync(profile, 'utf8')
  expect(saved).toContain('// user setting')
  expect(saved).toContain('"project"')
  expect(saved).not.toContain('obsolete')
  expect(saved).not.toContain('last_logged_in_user')
  expect(saved).toContain('Octocat')
})

it('publishes only complete device prompts on the expected sign-in site', () => {
  const start = 'To authenticate, visit https://github.com/login/device and enter code '
  expect(parseNativeCliPrompt('copilot', `${start}ABCD-12`)).toBeNull()
  expect(parseNativeCliPrompt('copilot', `${start}\x1b[32mABCD-1234\x1b[0m\n`)).toEqual({
    url: 'https://github.com/login/device',
    userCode: 'ABCD-1234'
  })
  expect(
    parseNativeCliPrompt('copilot', 'https://github.com@invalid.example/login/device ABCD-1234\n')
  ).toBeNull()
  expect(parseNativeCliPrompt('grok', 'Error: https://auth.x.ai/oauth2/device/code\n')).toBeNull()
  expect(
    parseNativeCliPrompt('grok', 'Visit https://accounts.x.ai/activate?user_code=ABC')
  ).toBeNull()
  expect(
    parseNativeCliPrompt('grok', 'Visit https://accounts.x.ai/activate\nCode: 123456\n')
  ).toEqual({
    url: 'https://accounts.x.ai/activate',
    userCode: '123456'
  })
})
