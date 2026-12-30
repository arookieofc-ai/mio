import { expect, it } from 'vitest'
import { guardWslUncPathAccess } from '../filesystem/wsl-unc-access-gate'
import {
  resetWslBridgeOfflineForTests,
  resolveWslBridgeOfflineForRun
} from './wsl-bridge-offline-policy'
import {
  runAsWslBridgeMove,
  setWslBridgeOfflineProjectRoots,
  wslBridgeOfflineSubjectOfPath
} from './wsl-bridge-offline'

it('refuses only bridge projects and limits migration access to the active distro and run', async () => {
  const platform = process.platform
  const project = '//wsl.localhost/Ubuntu/home/project'
  const file = '//WSL$/ubuntu/home/project/file'
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    resolveWslBridgeOfflineForRun('synthetic-install-79', {
      gateOpen: true,
      optedIn: true,
      automaticMovesEnabled: () => true
    })
    setWslBridgeOfflineProjectRoots(() => [project, '//wsl$/Debian/home/other'])
    expect(wslBridgeOfflineSubjectOfPath(`${project}s`)).toBeNull()
    expect(wslBridgeOfflineSubjectOfPath('//wsl$/ubuntu/home/.config')).toBeNull()
    expect(wslBridgeOfflineSubjectOfPath('//server/share')).toBeNull()
    await expect(guardWslUncPathAccess(file, async () => 1, { wake: true })).rejects.toMatchObject({
      code: 'WSL_BRIDGE_OFFLINE'
    })
    const after = Promise.withResolvers<void>()
    const detached = await runAsWslBridgeMove('Ubuntu', async () => {
      expect(wslBridgeOfflineSubjectOfPath(file)).toBeNull()
      expect(wslBridgeOfflineSubjectOfPath('//wsl$/debian/home/other')).toMatchObject({
        distro: 'debian'
      })
      return { observation: after.promise.then(() => wslBridgeOfflineSubjectOfPath(file)) }
    })
    after.resolve()
    await expect(detached.observation).resolves.toMatchObject({ distro: 'ubuntu' })
  } finally {
    setWslBridgeOfflineProjectRoots(null)
    resetWslBridgeOfflineForTests()
    Object.defineProperty(process, 'platform', { value: platform })
  }
})
