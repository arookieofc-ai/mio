import { expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/mio-profiles/constants'
import { ClaudeWslProfileRouter } from './claude-profile-wsl-router'

const guest = vi.hoisted(() => ({
  writing: Promise.withResolvers<void>(),
  release: Promise.withResolvers<void>(),
  preparing: Promise.withResolvers<void>(),
  finishSetup: Promise.withResolvers<void>(),
  profiles: new Set<string>(),
  pointer: ''
}))

vi.mock('../../../wsl/discovery/distro-catalog', () => ({
  getWslHomeAsync: async (distro: string) => `//wsl.localhost/${distro}/home/user`
}))
vi.mock('./claude-profile-wsl-ownership', () => ({ ownsWslClaudeProfile: async () => true }))
vi.mock('./claude-profile-wsl-guest-operations', () => ({
  guestLogin: async () => ({ email: 'user@example.test' }),
  runGuestProfile: async (_distro: string, _home: string, id: string, operation: string) => {
    if (operation === 'prepare-api') {
      guest.preparing.resolve()
      await guest.finishSetup.promise
      guest.profiles.add(id)
    } else if (operation === 'remove') {
      guest.profiles.delete(id)
    }
  },
  writePointer: async (_distro: string, _pointer: string, home: string) => {
    if (home.endsWith('/a/home')) {
      guest.writing.resolve()
      await guest.release.promise
    }
    guest.pointer = home
  }
}))

it('keeps a removed API profile deleted when guest setup is still in progress', async () => {
  const settings = getDefaultSettings('/home/user')
  const router = new ClaudeWslProfileRouter({ dataRoot: '/mio', getSettings: () => settings })
  const setup = router.prepareAccount('Ubuntu', 'pending', 'api-key')
  await guest.preparing.promise
  const removal = router.removeAccount('ubuntu', 'pending')
  // Let an unrelated removal finish while this profile is still being prepared.
  await router.removeAccount('Ubuntu', 'other')
  guest.finishSetup.resolve()
  await Promise.all([setup, removal])
  expect(guest.profiles.has('pending')).toBe(false)
})

it('rejects a superseded WSL launch and leaves the later selection in the guest pointer', async () => {
  const settings = getDefaultSettings('/home/user')
  settings.claudeManagedAccounts = ['a', 'b'].map((id) => {
    const home = `/home/user/.local/share/mio/claude-profiles/${id}/home`
    return {
      id,
      email: 'user@example.test',
      managedAuthRuntime: 'wsl',
      wslDistro: 'Ubuntu',
      managedAuthPath: `//wsl.localhost/Ubuntu${home}`,
      wslLinuxAuthPath: home,
      authMethod: 'subscription-oauth',
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 1
    }
  })
  settings.activeClaudeManagedAccountIdsByRuntime = { host: null, wsl: { Ubuntu: 'a' } }
  const router = new ClaudeWslProfileRouter({
    dataRoot: '/mio',
    getSettings: () => settings,
    runSetup: async () => {}
  })
  const launch = router.prepareLaunch('Ubuntu')
  await guest.writing.promise
  settings.activeClaudeManagedAccountIdsByRuntime.wsl.Ubuntu = 'b'
  const switched = router.publish('ubuntu')
  guest.release.resolve()
  await expect(launch).rejects.toThrow()
  await switched
  expect(guest.pointer).toBe('/home/user/.local/share/mio/claude-profiles/b/home')
})
