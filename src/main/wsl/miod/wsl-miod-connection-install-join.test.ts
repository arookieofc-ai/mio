import { expect, it } from 'vitest'
import type { MiodHostTransport } from '../../managed-server/install/miod-host-transport'
import { WslMiodNotInstalledError } from './wsl-miod-connection-errors'
import { WslMiodConnectionManager } from './wsl-miod-connection'
import { refuseUninstalled } from './wsl-miod-install-refusal'

it('shares the launch refusal and lets an explicit connect install once', async () => {
  const gate = Promise.withResolvers<void>()
  const attempts: boolean[] = []
  const released: string[] = []
  const manager = new WslMiodConnectionManager({
    createTransport: () => ({}) as MiodHostTransport,
    deployAndLaunch: async (distro, options) => {
      attempts.push(options.requireInstalled === true)
      await gate.promise
      await refuseUninstalled(
        distro,
        options,
        {
          release: async (name) => {
            released.push(name)
            return 'exited'
          }
        },
        { holder: 'spawned' },
        { activationRecord: { active: null } }
      )
      throw new Error('installation requested')
    }
  })
  const requireRunning = async () => true
  const launch = manager.ensure('Ubuntu', { requireRunning, requireInstalled: true })
  const retry = manager.ensure('Ubuntu', { requireRunning, requireInstalled: true })
  const explicit = manager.ensure('Ubuntu', { requireRunning })
  gate.resolve()
  await Promise.all([
    expect(launch).rejects.toBeInstanceOf(WslMiodNotInstalledError),
    expect(retry).rejects.toBeInstanceOf(WslMiodNotInstalledError),
    expect(explicit).rejects.toThrow('installation requested')
  ])
  expect(attempts).toEqual([true, false])
  expect(released).toEqual(['Ubuntu'])
})
