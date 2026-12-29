import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { GitHubAppInstallationRegistry } from './github-app-installations'

describe('GitHub App installation registry', () => {
  it('allows every repository for an all-repository installation', () => {
    const registry = new GitHubAppInstallationRegistry(new DatabaseSync(':memory:'))
    registry.applyEvent(
      'installation',
      Buffer.from(
        JSON.stringify({
          action: 'created',
          installation: {
            id: 42,
            repository_selection: 'all',
            account: { login: 'arookieofc', type: 'User' }
          }
        })
      )
    )
    expect(registry.allows('42', 'arookieofc/orca')).toBe(true)
    expect(registry.allows('42', 'other/repository')).toBe(true)
  })

  it('keeps selected repositories scoped and removes them from the registry', () => {
    const registry = new GitHubAppInstallationRegistry(new DatabaseSync(':memory:'))
    registry.applyEvent(
      'installation',
      Buffer.from(
        JSON.stringify({
          action: 'created',
          installation: {
            id: 42,
            repository_selection: 'selected',
            repositories: [{ full_name: 'arookieofc/orca' }]
          }
        })
      )
    )
    expect(registry.allows('42', 'arookieofc/orca')).toBe(true)
    expect(registry.allows('42', 'other/repository')).toBe(false)
    registry.applyEvent(
      'installation_repositories',
      Buffer.from(
        JSON.stringify({
          action: 'removed',
          installation: { id: 42 },
          repositories_removed: [{ full_name: 'arookieofc/orca' }]
        })
      )
    )
    expect(registry.allows('42', 'arookieofc/orca')).toBe(false)
  })

  it('rejects a comment from an installation that was never registered', () => {
    const registry = new GitHubAppInstallationRegistry(new DatabaseSync(':memory:'))

    expect(registry.authorizeComment('42', 'arookieofc/orca')).toBe(false)
    expect(registry.list()).toEqual([])
  })

  it('does not widen callback-only registrations to every repository', () => {
    const registry = new GitHubAppInstallationRegistry(new DatabaseSync(':memory:'))
    registry.register({ installationId: '42', repositories: [], suspended: false })

    expect(registry.authorizeComment('42', 'arookieofc/orca')).toBe(false)
    expect(registry.authorizeComment('42', 'other/repository')).toBe(false)
  })
})
