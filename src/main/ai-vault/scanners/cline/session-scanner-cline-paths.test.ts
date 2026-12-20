import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { AI_VAULT_AGENT_SOURCES } from '../../discovery/session-scanner-agent-sources'
import { buildAiVaultServiceEnv } from '../../scan-service/session-scanner-service-env'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('resolves CLINE_SESSION_DATA_DIR > CLINE_DATA_DIR > CLINE_DIR, skipping relative overrides', () => {
  const clineDir = join(tmpdir(), 'cline-dir')
  const dataDir = join(tmpdir(), 'cline-data')
  const env = buildAiVaultServiceEnv({ CLINE_DIR: clineDir, CLINE_DATA_DIR: dataDir })
  vi.stubEnv('CLINE_DIR', env.CLINE_DIR)
  vi.stubEnv('CLINE_DATA_DIR', 'relative/data')
  vi.stubEnv('CLINE_SESSION_DATA_DIR', 'relative/sessions')
  expect(AI_VAULT_AGENT_SOURCES.cline.rootDirs({}, [])).toEqual([
    join(clineDir, 'data', 'sessions')
  ])

  vi.stubEnv('CLINE_DATA_DIR', env.CLINE_DATA_DIR)
  expect(AI_VAULT_AGENT_SOURCES.cline.rootDirs({}, [])).toEqual([join(dataDir, 'sessions')])

  const sessionsDir = join(tmpdir(), 'cline-sessions')
  vi.stubEnv('CLINE_SESSION_DATA_DIR', sessionsDir)
  expect(AI_VAULT_AGENT_SOURCES.cline.rootDirs({}, [])).toEqual([sessionsDir])
})
