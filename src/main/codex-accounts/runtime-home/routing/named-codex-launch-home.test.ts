import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/mio-profiles/constants'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { CodexManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type * as CodexHomePathsModule from '../../../codex/configuration/homes/codex-home-paths'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import { prepareNamedCodexLaunchHome } from './named-codex-launch-home'
import { prepareCodexChatAccount } from '../../../codex/structured/launch/codex-structured-launch-account'
import { replaceCodexAuth } from '../../../codex/structured/launch/codex-auth-epoch'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'

const systemHomeState = vi.hoisted(() => ({ path: '' }))
vi.mock('../../../codex/configuration/homes/codex-home-paths', async (importOriginal) => {
  const actual = await importOriginal<typeof CodexHomePathsModule>()
  return { ...actual, getSystemCodexHomePath: () => systemHomeState.path }
})

vi.mock('../../../codex/trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../../../codex/trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))

function createAuth(email: string, accountId: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      email,
      'https://api.openai.com/auth': {
        chatgpt_account_id: accountId,
        workspace_account_id: accountId
      }
    })
  ).toString('base64url')
  return JSON.stringify({
    tokens: {
      id_token: `${header}.${payload}.`,
      account_id: accountId,
      access_token: 'synthetic-access',
      refresh_token: 'synthetic-refresh'
    }
  })
}

type Fixture = ReturnType<typeof createFixture>
let fixture: Fixture

function createFixture(shared = false) {
  const root = mkdtempSync(join(tmpdir(), 'mio-named-codex-home-'))
  const userData = join(root, 'user-data')
  const managedRoot = join(userData, 'codex-accounts')
  const systemHome = join(root, '.codex')
  mkdirSync(systemHome, { recursive: true })
  writeFileSync(join(systemHome, 'auth.json'), createAuth('system@synthetic.test', 'system'))
  writeFileSync(join(systemHome, 'config.toml'), 'model_provider = "openai"\n')
  mkdirSync(join(systemHome, 'rules'), { recursive: true })
  writeFileSync(join(systemHome, 'rules', 'global.rules'), 'synthetic rule')

  function makeAccount(id: string): CodexManagedAccount {
    const managedHomePath = join(managedRoot, id, 'home')
    mkdirSync(managedHomePath, { recursive: true })
    writeFileSync(join(managedHomePath, '.mio-managed-home'), `${id}\n`)
    writeFileSync(join(managedHomePath, 'auth.json'), createAuth(`${id}@synthetic.test`, id))
    writeFileSync(join(managedHomePath, 'config.toml'), 'model_provider = "openai"\n')
    return {
      id,
      email: `${id}@synthetic.test`,
      managedHomePath,
      providerAccountId: id,
      workspaceAccountId: id,
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 100
    }
  }

  const accountA = makeAccount('account-a')
  const accountB = makeAccount('account-b')
  let settings: GlobalSettings = {
    ...getDefaultSettings(root),
    codexShareHistoryAcrossAccounts: shared,
    codexManagedAccounts: [accountA, accountB],
    activeCodexManagedAccountId: 'account-b',
    activeCodexManagedAccountIdsByRuntime: { host: 'account-b', wsl: {} }
  }
  systemHomeState.path = systemHome

  const deps = {
    settings: () => settings,
    resolve: async (account: CodexManagedAccount) => {
      const { resolveHostCodexManagedHomeVerdict } =
        await import('../../managed-homes/host-codex-managed-home-ownership')
      const verdict = resolveHostCodexManagedHomeVerdict({
        candidatePath: account.managedHomePath,
        managedAccountsRoot: managedRoot,
        systemCodexHomePath: systemHome,
        expectedAccountId: account.id
      })
      return verdict.kind === 'owned'
        ? { kind: 'owned' as const, homePath: account.managedHomePath }
        : verdict.kind === 'untrusted'
          ? { kind: 'untrusted' as const }
          : { kind: 'indeterminate' as const }
    },
    managedAccountsRoot: managedRoot,
    prepared: () => false,
    prepareHistory: async () => {}
  }

  return {
    root,
    userData,
    managedRoot,
    systemHome,
    accountA,
    accountB,
    deps,
    getSettings: () => settings,
    updateSettings: (patch: Partial<GlobalSettings>) => {
      settings = { ...settings, ...patch }
    },
    read: (path: string) => readFileSync(path, 'utf-8')
  }
}

beforeEach(() => {
  fixture = createFixture(false)
  vi.stubEnv('MIO_USER_DATA_PATH', fixture.userData)
  vi.stubEnv('HOME', fixture.root)
  vi.stubEnv('USERPROFILE', fixture.root)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  systemHomeState.path = ''
  rmSync(fixture.root, { recursive: true, force: true })
})

function target(accountId: string | null) {
  return { accountId, current: () => true }
}

describe('named Codex launch home', () => {
  it('keeps a prepared chat launch valid across auth rotation and custom provider config', async () => {
    const { accountA, accountB, systemHome } = fixture
    writeFileSync(join(systemHome, 'config.toml'), 'model_provider = "magpie"\n')
    writeFileSync(
      join(accountA.managedHomePath, 'config.toml'),
      'model_provider = "magpie"\ncli_auth_credentials_store = "auto"\n'
    )
    const record = agentSessionRecordFixture()
    record.provider = 'codex'
    record.accountHome = { variable: 'CODEX_HOME', path: accountB.managedHomePath }
    const launch = await prepareCodexChatAccount(
      { record, targetAccount: target(accountA.id), readOnly: null },
      async (_record, _directory, named) => {
        const path = await prepareNamedCodexLaunchHome(
          named!.targetAccount,
          { CODEX_HOME: '/custom/codex', CODEX_ACCESS_TOKEN: 'external-token' },
          { deferConfigSync: () => {}, onVerified: named!.onVerified },
          fixture.deps
        )
        return { variable: 'CODEX_HOME', path: path! }
      },
      fixture.root,
      null
    )
    expect(launch.accountHome.path).toBe(accountA.managedHomePath)
    await launch.verifyAccount!(accountA.managedHomePath)
    await expect(launch.verifyAccount!(accountB.managedHomePath)).rejects.toMatchObject({
      reason: 'accountSwitchInProgress'
    })
    await replaceCodexAuth(accountA.managedHomePath, async () => {
      const file = join(accountA.managedHomePath, 'auth.json')
      writeFileSync(file, fixture.read(file))
    })
    await expect(launch.verifyAccount!(accountA.managedHomePath)).resolves.toBeUndefined()
  })

  it('prepares only the requested managed home and leaves selection and system auth untouched', async () => {
    const { accountA, accountB, systemHome } = fixture
    const systemBefore = fixture.read(join(systemHome, 'auth.json'))
    const bBefore = fixture.read(join(accountB.managedHomePath, 'auth.json'))
    const result = await prepareNamedCodexLaunchHome(
      target('account-a'),
      {},
      { deferConfigSync: () => {} },
      fixture.deps
    )
    expect(result).toBe(accountA.managedHomePath)
    expect(fixture.getSettings().activeCodexManagedAccountIdsByRuntime?.host).toBe('account-b')
    expect(fixture.read(join(systemHome, 'auth.json'))).toBe(systemBefore)
    expect(fixture.read(join(accountB.managedHomePath, 'auth.json'))).toBe(bBefore)
    expect(fixture.read(join(accountA.managedHomePath, 'rules', '_mio-global-global.rules'))).toBe(
      'synthetic rule'
    )
  })

  it('allows API-key or missing auth.json in a managed home without fencing launch', async () => {
    const { accountA } = fixture
    writeFileSync(
      join(accountA.managedHomePath, 'auth.json'),
      JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-test' })
    )
    const result = await prepareNamedCodexLaunchHome(
      target('account-a'),
      {},
      { deferConfigSync: () => {} },
      fixture.deps
    )
    expect(result).toBe(accountA.managedHomePath)
  })

  it('refuses a foreign ownership marker without falling back to system default', async () => {
    const { accountA } = fixture
    writeFileSync(join(accountA.managedHomePath, '.mio-managed-home'), 'account-b\n')
    await expect(
      prepareNamedCodexLaunchHome(
        target('account-a'),
        {},
        { deferConfigSync: () => {} },
        {
          ...fixture.deps,
          resolve: async () => ({ kind: 'untrusted' as const })
        }
      )
    ).rejects.toBeInstanceOf(ManagedCodexHomeTemporarilyUnavailableError)
  })

  it('prepares system default as null without writing live settings', async () => {
    const { systemHome } = fixture
    const configBefore = fixture.read(join(systemHome, 'config.toml'))
    const result = await prepareNamedCodexLaunchHome(
      target(null),
      { CODEX_HOME: '/custom/codex' },
      {},
      fixture.deps
    )
    expect(result).toBeNull()
    expect(fixture.read(join(systemHome, 'config.toml'))).toBe(configBefore)
  })
})
