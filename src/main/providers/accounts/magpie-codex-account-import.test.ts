import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeTestStores,
  createStore,
  testState,
  writeDataFile
} from '../../persistence/persistence-test-harness'
import { CodexManagedHomeLifecycle } from '../../codex-accounts/managed-homes/codex-managed-home-lifecycle'
import { CodexManagedHomePath } from '../../codex-accounts/managed-homes/codex-managed-home-path'
import {
  recoverCodexLogins,
  stageCodexLogin
} from '../../codex-accounts/account-management/codex-imported-login'
import { syncSystemConfigIntoManagedCodexHome } from '../../codex/configuration/settings/codex-config-mirror'
import { parseMagpieCodexLogins } from './magpie-codex-account-import'

function idToken(email: string, accountId: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ email, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus', chatgpt_account_id: accountId } })}.signature`
}

function login(id: string, email: string, accountId: string, authMode = 'chatgpt') {
  return {
    id,
    agent: 'codex',
    user: email,
    plan: 'plus',
    auth: {
      auth_mode: authMode,
      OPENAI_API_KEY: null,
      tokens: {
        access_token: `access-${id}`,
        refresh_token: `refresh-${id}`,
        id_token: idToken(email, accountId),
        account_id: accountId
      }
    }
  }
}

describe('Magpie Codex login import', () => {
  it('recovers a staged login once without activating it and preserves system config on mirror', async () => {
    testState.dir = await mkdtemp(join(tmpdir(), 'mio-codex-magpie-'))
    try {
      const systemHomePath = join(testState.dir, 'system')
      await mkdir(systemHomePath)
      const original = 'model_provider = "magpie"\n\n[model_providers.magpie]\nname = "magpie"\n'
      await writeFile(join(systemHomePath, 'config.toml'), original)
      writeDataFile({
        schemaVersion: 1,
        settings: {
          activeCodexManagedAccountId: 'work',
          codexManagedAccounts: [
            {
              id: 'work',
              email: 'Work',
              managedHomePath: join(testState.dir, 'work'),
              apiAccount: true,
              createdAt: 1,
              updatedAt: 1,
              lastAuthenticatedAt: 1
            }
          ]
        }
      })
      const store = createStore()
      const paths = new CodexManagedHomePath()
      const homes = new CodexManagedHomeLifecycle(paths)
      const [candidate] = parseMagpieCodexLogins(
        JSON.stringify([login('new', 'new@example.com', 'new-account')])
      ).candidates
      const staged = await stageCodexLogin(paths, homes, candidate, { runtime: 'host' })
      expect(store.getSettings().codexManagedAccounts).toHaveLength(1)
      await recoverCodexLogins(store, paths)
      await closeTestStores()
      const reopened = createStore()
      await recoverCodexLogins(reopened, paths)
      const settings = reopened.getSettings()
      expect(settings.codexManagedAccounts.map((account) => account.email)).toEqual([
        'Work',
        'new@example.com'
      ])
      expect(settings.activeCodexManagedAccountId).toBe('work')
      const runtimeHomePath = staged.managedHomePath
      expect(syncSystemConfigIntoManagedCodexHome({ systemHomePath, runtimeHomePath })).toBe(true)
      const mirrored = await readFile(join(runtimeHomePath, 'config.toml'), 'utf8')
      expect(mirrored).toContain('model_provider = "magpie"')
      expect(mirrored).toContain('[model_providers.magpie]')
      expect(await readFile(join(systemHomePath, 'config.toml'), 'utf8')).toBe(original)
      expect(JSON.stringify(settings.codexManagedAccounts)).not.toContain('refresh-new')
    } finally {
      await closeTestStores()
      await rm(testState.dir, { recursive: true, force: true })
    }
  })

  it('rejects hidden or mismatched identities and mixed API credentials', () => {
    const original = login('account', 'one@example.com', 'first')
    const result = parseMagpieCodexLogins(
      JSON.stringify([
        { ...original, hidden: 'removed' },
        { ...original, auth: { ...original.auth, apiKey: 'secret' } },
        {
          ...original,
          auth: { ...original.auth, tokens: { ...original.auth.tokens, account_id: 'other' } }
        }
      ])
    )
    expect(result).toEqual({ candidates: [], ignored: 3 })
  })

  it('reads OAuth login records and ignores API providers and other agents', () => {
    const result = parseMagpieCodexLogins(
      JSON.stringify([
        login('oauth-1', 'one@example.com', 'account-1'),
        login('api-1', 'api@example.com', 'account-api', 'apikey'),
        { id: 'claude-1', agent: 'claude', auth: {} }
      ])
    )

    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]).toMatchObject({
      sourceId: 'oauth-1',
      label: 'one@example.com',
      identity: {
        email: 'one@example.com',
        providerAccountId: 'account-1'
      }
    })
    expect(result.candidates[0].authContents).not.toContain('api@example.com')
    expect(result.ignored).toBe(2)
  })

  it('deduplicates the same OAuth identity before account creation', () => {
    const result = parseMagpieCodexLogins(
      JSON.stringify([
        login('oauth-1', 'one@example.com', 'account-1'),
        login('oauth-duplicate', 'one@example.com', 'account-1')
      ])
    )

    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].sourceId).toBe('oauth-1')
    expect(result.ignored).toBe(1)
  })
})
