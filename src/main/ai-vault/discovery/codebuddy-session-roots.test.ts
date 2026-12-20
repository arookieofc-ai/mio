import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { buildAiVaultServiceEnv } from '../scan-service/session-scanner-service-env'
import { AI_VAULT_AGENT_SOURCES } from './session-scanner-agent-sources'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('uses only absolute CodeBuddy config overrides on the host and keeps WSL projects under the guest home', () => {
  const customConfigDir = join(tmpdir(), 'custom-codebuddy-config')
  const env = buildAiVaultServiceEnv({ CodeBuddy_Config_Dir: customConfigDir }, 'win32')
  vi.stubEnv('CODEBUDDY_CONFIG_DIR', env.CODEBUDDY_CONFIG_DIR)
  expect(AI_VAULT_AGENT_SOURCES.codebuddy.rootDirs({}, ['/home/guest'])).toEqual([
    join(customConfigDir, 'projects'),
    join('/home/guest', '.codebuddy', 'projects')
  ])
  vi.stubEnv('CODEBUDDY_CONFIG_DIR', 'relative/config')
  expect(AI_VAULT_AGENT_SOURCES.codebuddy.rootDirs({}, [])).toEqual([
    join(homedir(), '.codebuddy', 'projects')
  ])
})
