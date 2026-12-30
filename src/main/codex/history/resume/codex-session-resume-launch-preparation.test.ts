import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/mio-profiles/constants'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type * as CodexHomePathsModule from '../../configuration/homes/codex-home-paths'
import { codexHookService } from '../../hooks/installation/hook-service'
import { CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE } from '../../../ipc/pty/host-env/codex-home'
import { writeApiProvider } from '../../../providers/accounts/native-api-provider'
import { createCodexSessionResumeLaunchPreparation } from './codex-session-resume-launch-preparation'
import type { CodexSessionResumePreparation } from './codex-session-resume-home'

const THREAD_ID = '00000000-0000-4000-8000-000000001490'
const DAY_REL = join('2026', '12', '14', `rollout-2026-12-14T00-00-00-${THREAD_ID}.jsonl`)
const ROLLOUT_BYTES = `{"type":"session_meta","payload":{"id":"${THREAD_ID}"}}\n`

const systemHomeState = vi.hoisted(() => ({ path: '' }))
vi.mock('../../configuration/homes/codex-home-paths', async (importOriginal) => {
  const actual = await importOriginal<typeof CodexHomePathsModule>()
  return { ...actual, getSystemCodexHomePath: () => systemHomeState.path }
})

const dirsToClean: string[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  systemHomeState.path = ''
  while (dirsToClean.length > 0) {
    await rm(dirsToClean.pop()!, { recursive: true, force: true })
  }
})

function stubCodexHookPreparation(): void {
  const skipped = {
    agent: 'codex' as const,
    state: 'skipped' as const,
    configPath: '',
    managedHooksPresent: false,
    detail: null
  }
  vi.spyOn(codexHookService, 'installForLaunchPrep').mockResolvedValue(skipped)
  vi.spyOn(codexHookService, 'refreshRuntimeUserHooksForLaunchPrep').mockResolvedValue(skipped)
}

async function setupSeededHomes(overrides: Partial<GlobalSettings> = {}) {
  stubCodexHookPreparation()
  const root = await mkdtemp(join(tmpdir(), 'mio-codex-resume-routing-'))
  dirsToClean.push(root)
  vi.stubEnv('MIO_USER_DATA_PATH', join(root, 'user-data'))
  const systemHome = join(root, 'system-codex')
  systemHomeState.path = systemHome
  const homeA = join(root, 'account-a')
  const homeB = join(root, 'account-b')
  const homeC = join(root, 'account-c')
  await Promise.all(
    [systemHome, homeA, homeB, homeC].map((home) => mkdir(home, { recursive: true }))
  )
  const rolloutA = join(homeA, 'sessions', DAY_REL)
  await mkdir(join(homeA, 'sessions', '2026', '12', '14'), { recursive: true })
  await writeFile(rolloutA, ROLLOUT_BYTES)
  const accounts = [
    {
      id: 'acc-a',
      email: 'a@example.test',
      managedHomePath: homeA,
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 100
    },
    {
      id: 'acc-b',
      email: 'b@example.test',
      managedHomePath: homeB,
      createdAt: 2,
      updatedAt: 2,
      lastAuthenticatedAt: 100
    },
    {
      id: 'acc-c',
      email: 'c@example.test',
      managedHomePath: homeC,
      createdAt: 3,
      updatedAt: 3,
      lastAuthenticatedAt: 100
    }
  ]
  let settings: GlobalSettings = {
    ...getDefaultSettings(root),
    codexShareHistoryAcrossAccounts: true,
    activeCodexManagedAccountId: 'acc-b',
    activeCodexManagedAccountIdsByRuntime: { host: 'acc-b', wsl: {} },
    codexManagedAccounts: accounts,
    ...overrides
  }
  let selectedHome: string | null = homeB
  const runtimeHome = {
    getHostCodexHomePathsForSessionDiscovery: () => [homeA, homeB, homeC],
    getRetainedHostCodexHookHomePaths: () => [homeA],
    isHostSystemDefaultRealHomeSelected: () => selectedHome === null,
    prepareAccountHistoryForPinnedHome: async () => {},
    resolveSelectedHostAccountCodexHomePathForResume: () => selectedHome
  }
  return {
    homeA,
    homeB,
    homeC,
    rolloutA,
    runtimeHome,
    getSettings: () => settings,
    setSettings: (patch: Partial<GlobalSettings>) => {
      settings = { ...settings, ...patch }
    },
    setSelectedHome: (home: string | null) => {
      selectedHome = home
    }
  }
}

type SeededHomes = Awaited<ReturnType<typeof setupSeededHomes>>

function createPreparation(env: SeededHomes) {
  return createCodexSessionResumeLaunchPreparation({
    getRuntimeHome: () => env.runtimeHome,
    getSettings: env.getSettings
  })
}

function resumeOf(value: CodexSessionResumePreparation | null) {
  expect(value?.outcome).toBe('resume')
  if (value?.outcome !== 'resume') {
    throw new Error('Expected a resume preparation')
  }
  return value
}

function sessionOf(env: SeededHomes) {
  return { key: 'session_id' as const, id: THREAD_ID, transcriptPath: env.rolloutA }
}

describe('Codex real terminal resume routing', () => {
  it('validates the pinned API key even when another account is selected', async () => {
    const env = await setupSeededHomes()
    env.setSettings({
      codexManagedAccounts: env
        .getSettings()
        .codexManagedAccounts.map((account) =>
          account.id === 'acc-a' ? { ...account, apiAccount: true } : account
        )
    })
    await writeApiProvider('codex', env.homeA, {
      label: 'Origin',
      baseUrl: 'https://example.test/v1',
      models: ['model-a'],
      apiKey: 'test-key'
    })
    const directory = join(env.homeA, '.mio-api')
    const key = (await readdir(directory)).find((name) => name.endsWith('.key'))!
    await rm(join(directory, key))
    await expect(
      createPreparation(env).prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target: { runtime: 'host' }
      })
    ).rejects.toThrow('missing or invalid key')
  })

  it('keeps manual and provenance resumes in the origin and copies explicit selected resumes', async () => {
    const env = await setupSeededHomes()
    const { prepareCodexSessionResumeForLaunch } = createPreparation(env)
    const target = { runtime: 'host' as const }

    const manual = resumeOf(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target
      })
    )
    expect(manual.codexHomePath).toBe(env.homeA)
    expect(manual.validateDispatch).toBeUndefined()
    await expect(stat(join(env.homeB, 'sessions', DAY_REL))).rejects.toThrow()

    const provenance = resumeOf(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target,
        useSelectedAccount: false
      })
    )
    expect(provenance.codexHomePath).toBe(env.homeA)
    await expect(stat(join(env.homeB, 'sessions', DAY_REL))).rejects.toThrow()

    const selected = resumeOf(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target,
        useSelectedAccount: true
      })
    )
    expect(selected.codexHomePath).toBe(env.homeB)
    expect(await readFile(join(env.homeB, 'sessions', DAY_REL), 'utf8')).toBe(ROLLOUT_BYTES)
    expect(await readFile(env.rolloutA, 'utf8')).toBe(ROLLOUT_BYTES)
  })

  it('stays private when sharing is off and rechecks sharing before copying', async () => {
    const env = await setupSeededHomes({ codexShareHistoryAcrossAccounts: false })
    const { prepareCodexSessionResumeForLaunch } = createPreparation(env)
    const target = { runtime: 'host' as const }

    const privateResume = resumeOf(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target,
        useSelectedAccount: true
      })
    )
    expect(privateResume.codexHomePath).toBe(env.homeA)
    expect(privateResume.validateDispatch).toBeUndefined()
    await expect(stat(join(env.homeB, 'sessions', DAY_REL))).rejects.toThrow()

    env.setSettings({ codexShareHistoryAcrossAccounts: true })
    let selections = 0
    const toggling = createCodexSessionResumeLaunchPreparation({
      getRuntimeHome: () => ({
        ...env.runtimeHome,
        resolveSelectedHostAccountCodexHomePathForResume: () => {
          selections += 1
          if (selections === 2) {
            env.setSettings({ codexShareHistoryAcrossAccounts: false })
          }
          return env.homeB
        }
      }),
      getSettings: env.getSettings
    })
    await expect(
      toggling.prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target,
        useSelectedAccount: true
      })
    ).rejects.toThrow(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
    expect(selections).toBe(2)
    await expect(stat(join(env.homeB, 'sessions', DAY_REL))).rejects.toThrow()
  })

  it('refuses a divergent target rollout without overwriting it', async () => {
    const env = await setupSeededHomes()
    env.setSelectedHome(env.homeC)
    const divergent = join(env.homeC, 'sessions', DAY_REL)
    await mkdir(join(env.homeC, 'sessions', '2026', '12', '14'), { recursive: true })
    await writeFile(divergent, '{"divergent":true}\n')
    const { prepareCodexSessionResumeForLaunch } = createPreparation(env)

    await expect(
      prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target: { runtime: 'host' },
        useSelectedAccount: true
      })
    ).rejects.toThrow('different rollout')
    expect(await readFile(divergent, 'utf8')).toBe('{"divergent":true}\n')
  })

  it('validates selection and launch-home drift plus late sharing changes before dispatch', async () => {
    const env = await setupSeededHomes()
    const { prepareCodexSessionResumeForLaunch } = createPreparation(env)
    const prepared = resumeOf(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target: { runtime: 'host' },
        useSelectedAccount: true
      })
    )
    expect(() => prepared.validateDispatch?.(env.homeB)).not.toThrow()
    expect(() => prepared.validateDispatch?.(env.homeC)).toThrow(
      CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE
    )
    env.setSelectedHome(env.homeC)
    expect(() => prepared.validateDispatch?.(env.homeB)).toThrow(
      CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE
    )

    const sharingEnv = await setupSeededHomes()
    const sharingPreparation = createPreparation(sharingEnv)
    const sharingPrepared = resumeOf(
      await sharingPreparation.prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(sharingEnv),
        target: { runtime: 'host' },
        useSelectedAccount: true
      })
    )
    sharingEnv.setSettings({ codexShareHistoryAcrossAccounts: false })
    expect(() => sharingPrepared.validateDispatch?.(sharingEnv.homeB)).toThrow(
      CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE
    )
  })

  it('skips host resume preparation for WSL targets', async () => {
    const env = await setupSeededHomes()
    const { prepareCodexSessionResumeForLaunch } = createPreparation(env)
    expect(
      await prepareCodexSessionResumeForLaunch({
        providerSession: sessionOf(env),
        target: { runtime: 'wsl', wslDistro: 'Ubuntu' }
      })
    ).toBeNull()
  })
})
