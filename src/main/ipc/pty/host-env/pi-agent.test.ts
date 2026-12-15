import { describe, expect, it } from 'vitest'
import { getInheritedAgentSessionStampEnvKeysToDelete } from './pi-agent'

const EXPECTED_HOST_CREDENTIAL_KEYS = [
  'MIO_AZURE_DEVOPS_TOKEN',
  'MIO_AZURE_DEVOPS_PAT',
  'MIO_AZURE_DEVOPS_ACCESS_TOKEN',
  'MIO_GITEA_TOKEN',
  'MIO_BITBUCKET_ACCESS_TOKEN',
  'MIO_BITBUCKET_API_TOKEN'
] as const

describe('getInheritedAgentSessionStampEnvKeysToDelete', () => {
  it('includes all Mio host credential keys unless overridden in spawnEnv', () => {
    const defaultDeletions = getInheritedAgentSessionStampEnvKeysToDelete(undefined)
    for (const key of EXPECTED_HOST_CREDENTIAL_KEYS) {
      expect(defaultDeletions).toContain(key)
    }

    const withOverride = getInheritedAgentSessionStampEnvKeysToDelete({
      MIO_AZURE_DEVOPS_TOKEN: 'explicit-value'
    })
    expect(withOverride).not.toContain('MIO_AZURE_DEVOPS_TOKEN')
    expect(withOverride).toContain('MIO_AZURE_DEVOPS_PAT')
    expect(withOverride).toContain('MIO_GITEA_TOKEN')
  })
})
