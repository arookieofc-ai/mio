import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, expect, it, vi } from 'vitest'
import { acpLaunchSpecFor } from './acp-launch-registry'

const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

afterEach(() => {
  vi.unstubAllEnvs()
  if (hostPlatform) {
    Object.defineProperty(process, 'platform', hostPlatform)
  }
})

it('pins OMP ACP chats to the PI_CONFIG_DIR agent folder when PI_CODING_AGENT_DIR is unset', async () => {
  vi.stubEnv('PI_CODING_AGENT_DIR', undefined)
  vi.stubEnv('PI_CONFIG_DIR', undefined)
  const home = await acpLaunchSpecFor('omp')?.account.resolve({
    launchEnv: { PI_CONFIG_DIR: '.omp-work' },
    stateDirectory: '/tmp/mio-state'
  })
  expect(home).toEqual({
    variable: 'PI_CODING_AGENT_DIR',
    path: join(homedir(), '.omp-work', 'agent')
  })
})

it('resolves an inherited OMP config and pins a mixed-case Windows home over stale aliases', async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  vi.stubEnv('PI_CODING_AGENT_DIR', undefined)
  vi.stubEnv('PI_CONFIG_DIR', '.omp-inherited')
  const account = acpLaunchSpecFor('omp')?.account
  assert(account)
  const stateDirectory = join(homedir(), '.mio')
  const variable = 'PI_CODING_AGENT_DIR'
  const path = join(homedir(), '.custom-agent')
  await expect(account.resolve({ launchEnv: {}, stateDirectory })).resolves.toEqual({
    variable,
    path: join(homedir(), '.omp-inherited', 'agent')
  })
  await expect(
    account.resolve({ launchEnv: { Pi_Config_Dir: '.override' }, stateDirectory })
  ).resolves.toEqual({ variable, path: join(homedir(), '.override', 'agent') })
  const home = await account.resolve({ launchEnv: { pi_coding_agent_dir: path }, stateDirectory })
  expect(home).toEqual({ variable, path })
  expect(await account.environment(home, { pi_coding_agent_dir: 'stale' })).toEqual({
    PI_CODING_AGENT_DIR: path
  })
})
