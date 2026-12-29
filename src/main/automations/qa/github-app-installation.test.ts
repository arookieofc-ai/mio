import { describe, expect, it, vi } from 'vitest'
import {
  findGitHubQaInstallation,
  githubInstallationCoversRepository,
  repositoryFullName,
  validateGitHubAppInstallUrl,
  GitHubQaAppInstaller
} from './github-app-installation'
import { exchangeGitHubAppManifestCode } from './github-app-manifest'
import { completeGitHubAppCallback } from './github-app-callback'

const selected = {
  installationId: '42',
  accountLogin: 'arookieofc',
  repositories: [{ fullName: 'arookieofc/orca' }]
} as const

const allRepositories = { ...selected, repositories: null } as const

const state = (installations: readonly (typeof selected)[]) => ({
  installUrl: 'https://github.com/apps/mio/installations/new',
  account: { userId: '7', login: 'arookieofc' },
  installations,
  defaultBotId: null
})

describe('GitHub QA App installation', () => {
  it('matches selected and all-repository installations case-insensitively', () => {
    expect(githubInstallationCoversRepository(selected, 'AROOKIEOFC/ORCA')).toBe(true)
    expect(githubInstallationCoversRepository(allRepositories, 'someone/else')).toBe(true)
    expect(findGitHubQaInstallation(state([selected]), 'arookieofc/orca')).toEqual(selected)
    expect(findGitHubQaInstallation(state([selected]), 'arookieofc/other')).toBeUndefined()
  })

  it('validates the repository and install URL', () => {
    expect(repositoryFullName({ owner: 'arookieofc', repo: 'orca', host: 'github.com' })).toBe(
      'arookieofc/orca'
    )
    expect(() => repositoryFullName({ owner: 'a/b', repo: 'orca' })).toThrow()
    expect(validateGitHubAppInstallUrl('https://github.com/apps/mio/installations/new')).toBe(
      'https://github.com/apps/mio/installations/new'
    )
    expect(() =>
      validateGitHubAppInstallUrl('https://evil.example/apps/mio/installations/new')
    ).toThrow()
  })

  it('opens the app once and returns after the installation appears', async () => {
    const readState = vi
      .fn<() => Promise<ReturnType<typeof state>>>()
      .mockResolvedValueOnce(state([]))
      .mockResolvedValueOnce(state([selected]))
    const openExternal = vi.fn<(...args: [string]) => Promise<void>>().mockResolvedValue(undefined)
    const installer = new GitHubQaAppInstaller({
      readState,
      openExternal,
      intervalMs: 100,
      timeoutMs: 1_000,
      wait: vi.fn().mockResolvedValue(undefined)
    })

    await expect(
      installer.ensureRepository({ owner: 'arookieofc', repo: 'orca' })
    ).resolves.toEqual(selected)
    expect(openExternal).toHaveBeenCalledOnce()
    expect(readState).toHaveBeenCalledTimes(2)
  })

  it('exchanges a manifest code into the app configuration', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ id: 42, slug: 'mio-qa', webhook_secret: 'secret', pem: 'private-key' }),
          { status: 201 }
        )
      )
    await expect(exchangeGitHubAppManifestCode('temporary-code', fetchImpl)).resolves.toEqual({
      id: 42,
      slug: 'mio-qa',
      webhookSecret: 'secret',
      pem: 'private-key'
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.github.com/app-manifests/temporary-code/conversions',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('persists the configuration before activating its webhook secret', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: 42, webhook_secret: 'secret', pem: 'private-key' }), {
        status: 201
      })
    )
    const setWebhookSecret = vi.fn()
    const onAppCreated = vi.fn(async () => {})

    await completeGitHubAppCallback('temporary-code', setWebhookSecret, onAppCreated, fetchImpl)

    expect(onAppCreated).toHaveBeenCalledOnce()
    expect(setWebhookSecret).toHaveBeenCalledWith('secret')
  })
})
