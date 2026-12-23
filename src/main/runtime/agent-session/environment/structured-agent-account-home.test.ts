import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { isAgentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  resolveStructuredClaudeAccountHomePath,
  type StructuredClaudeAccountHomeDeps
} from './structured-agent-account-home'

const deps: StructuredClaudeAccountHomeDeps = {
  launchEnv: {},
  wslDistro: null,
  getClaudeConfigDirectory: () => undefined
}

it('resolves the system home for the default account, and refuses a named one it cannot describe', async () => {
  await expect(
    resolveStructuredClaudeAccountHomePath({ ...deps, account: { accountId: null } })
  ).resolves.toBe(join(homedir(), '.claude'))
  await expect(
    resolveStructuredClaudeAccountHomePath({
      ...deps,
      launchEnv: { CLAUDE_CONFIG_DIR: '  /env/claude ' },
      account: { accountId: null }
    })
  ).resolves.toBe('/env/claude')
  await expect(
    resolveStructuredClaudeAccountHomePath({
      ...deps,
      account: { accountId: 'no-such-account-zzz' }
    })
  ).rejects.toSatisfy(
    (error: unknown) =>
      isAgentSessionRefusalError(error) &&
      error.refusal.code === 'structured_agent_session_unsupported'
  )
})
