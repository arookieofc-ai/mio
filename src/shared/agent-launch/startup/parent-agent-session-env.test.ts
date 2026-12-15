import { describe, expect, it } from 'vitest'
import { stripInheritedAgentSessionEnv } from './parent-agent-session-env'

describe('stripInheritedAgentSessionEnv host credential boundary', () => {
  it('strips inherited Mio host integration tokens on POSIX and Windows (case-insensitively)', () => {
    const posixEnv: NodeJS.ProcessEnv = {
      PATH: '/usr/bin',
      MIO_AZURE_DEVOPS_API_BASE_URL: 'https://tfs.example',
      MIO_AZURE_DEVOPS_TOKEN: 'synthetic-token',
      MIO_AZURE_DEVOPS_PAT: 'synthetic-pat',
      MIO_AZURE_DEVOPS_ACCESS_TOKEN: 'synthetic-access',
      MIO_GITEA_TOKEN: 'synthetic-gitea',
      MIO_BITBUCKET_ACCESS_TOKEN: 'synthetic-bitbucket-access',
      MIO_BITBUCKET_API_TOKEN: 'synthetic-bitbucket-api'
    }
    stripInheritedAgentSessionEnv(posixEnv, { platform: 'linux' })
    expect(posixEnv).toEqual({
      PATH: '/usr/bin',
      MIO_AZURE_DEVOPS_API_BASE_URL: 'https://tfs.example'
    })

    const winEnv: NodeJS.ProcessEnv = {
      PATH: 'C:\\Windows',
      mio_azure_devops_token: 'synthetic-token',
      Mio_Azure_Devops_Pat: 'synthetic-pat',
      MIO_AZURE_DEVOPS_ACCESS_TOKEN: 'synthetic-access',
      Mio_Gitea_Token: 'synthetic-gitea',
      mio_bitbucket_access_token: 'synthetic-bitbucket-access',
      mio_bitbucket_api_token: 'synthetic-bitbucket-api'
    }
    stripInheritedAgentSessionEnv(winEnv, { platform: 'win32' })
    expect(winEnv).toEqual({ PATH: 'C:\\Windows' })
  })

  it('preserves an explicit launchEnv override if deliberately provided', () => {
    const env: NodeJS.ProcessEnv = { MIO_AZURE_DEVOPS_TOKEN: 'inherited-secret' }
    stripInheritedAgentSessionEnv(env, {
      platform: 'linux',
      launchEnv: { MIO_AZURE_DEVOPS_TOKEN: 'explicit-value' }
    })
    expect(env).toEqual({ MIO_AZURE_DEVOPS_TOKEN: 'explicit-value' })
  })
})
