import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { bindNativeCliHome } from '../../shared/agent-launch/environment/native-cli-account-environment'
import { parseNativeCliPrompt } from './native-cli-sign-in'
import { ManagedDataAccountService } from './service'

let root: string
let accounts: ManagedDataAccountService
const signal = new AbortController().signal

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'mio-native-account-'))
  accounts = new ManagedDataAccountService(join(root, 'profiles'))
  await accounts.listAfterMutations('grok')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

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
