import { expect, it } from 'vitest'
import { structuredAgentBaseEnvironment } from './structured-agent-shell-environment'

it('names a Windows PATH saved as `path` the way chat launch lookups read it (#64437)', () => {
  const env = structuredAgentBaseEnvironment({
    shellEnv: { path: 'C:\\Users\\me\\scoop\\shims', USERPROFILE: 'C:\\Users\\me' },
    policy: { inheritAll: true, names: [] },
    platform: 'win32'
  })

  expect(env).toEqual({ PATH: 'C:\\Users\\me\\scoop\\shims', USERPROFILE: 'C:\\Users\\me' })
})
