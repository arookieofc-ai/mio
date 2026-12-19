import { expect, it } from 'vitest'
import { resolveProviderChildEnv } from '../provider-process/provider-process-launch'
import { COPILOT_LAUNCH_SPEC } from './copilot-acp-launch-spec'

it('removes Windows Copilot permission overrides from both the launch and inherited environment', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const env = {
      copilot_allow_all: '1',
      Copilot_Assisted_Approval: '1',
      GH_HOST: 'github.example.com'
    }
    const inherited = { COPILOT_ALLOW_ALL: '1', copilot_assisted_approval: '1', PATH: 'bin' }
    const envToDelete = COPILOT_LAUNCH_SPEC.scrubEnvironment?.(env, inherited)

    expect(resolveProviderChildEnv({ env, envToDelete }, inherited)).toEqual({
      GH_HOST: 'github.example.com',
      PATH: 'bin'
    })
  } finally {
    if (platform) {
      Object.defineProperty(process, 'platform', platform)
    }
  }
})
