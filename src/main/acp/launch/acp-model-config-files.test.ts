import { join } from 'node:path'
import { expect, it } from 'vitest'
import { GOOSE_LAUNCH_SPEC } from '../../goose/goose-acp-launch-spec'
import { KIMI_LAUNCH_SPEC } from '../../kimi/kimi-acp-launch-spec'

it('stamps Goose config.yaml and secrets.yaml from its config folder', () => {
  const home = '/home/user'
  const files = (env: Record<string, string>) =>
    GOOSE_LAUNCH_SPEC.modelConfigFiles?.({ env, homePath: home, directory: '/work' })

  expect(files({ GOOSE_PATH_ROOT: '/goose-root' })).toEqual([
    join('/goose-root', 'config', 'config.yaml'),
    join('/goose-root', 'config', 'secrets.yaml')
  ])
  const configDir =
    process.platform === 'win32'
      ? join(home, 'AppData', 'Roaming', 'Block', 'goose', 'config')
      : join(home, '.config', 'goose')
  expect(files({})).toEqual([join(configDir, 'config.yaml'), join(configDir, 'secrets.yaml')])
})

it('stamps Kimi config.toml from the account home only', () => {
  const input = { homePath: '/home/user', directory: '/work' }
  expect(
    KIMI_LAUNCH_SPEC.modelConfigFiles?.({
      ...input,
      env: { KIMI_CODE_HOME: '/accounts/kimi' }
    })
  ).toEqual([join('/accounts/kimi', 'config.toml')])
  expect(KIMI_LAUNCH_SPEC.modelConfigFiles?.({ ...input, env: {} })).toEqual([])
})
