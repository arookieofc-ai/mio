import { expect, it } from 'vitest'
import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import type { WslHostConnector, WslHostReachability } from './wsl-host-connector-contract'
import { WslHostRequestedReconnects } from './wsl-host-requested-reconnect'

function host() {
  let record: WslHostDeploymentRecord = {
    kind: 'wsl',
    distro: 'Ubuntu',
    distroId: 'ubuntu-guid',
    environmentId: 'wsl:ubuntu',
    localPort: 4100,
    remotePort: 4101,
    createdAt: 1
  }
  let reachability: WslHostReachability = 'unreachable'
  let launches = 0
  const connector = {
    isSettling: () => false,
    reachability: async () => reachability,
    connect: async (distro, options) => {
      if (distro !== 'Ubuntu' || !options?.noBoot || !options.requireInstalled) {
        throw new Error('unsafe launch')
      }
      launches++
      reachability = 'available'
    }
  } satisfies Pick<WslHostConnector, 'isSettling' | 'reachability'> & {
    connect(...args: Parameters<WslHostConnector['connect']>): Promise<void>
  }
  const requests = new WslHostRequestedReconnects({
    connector: () => connector,
    deps: () => ({ isEnabled: () => true, readDistroId: async () => 'ubuntu-guid' }),
    record: async () => record,
    status: () => undefined,
    mayWake: () => true,
    parked: new Set()
  })
  return {
    reconnect: () => requests.reconnect(record.environmentId),
    crash: () => {
      reachability = 'unreachable'
    },
    replaceDistro: () => {
      record = { ...record, distroId: 'replacement' }
    },
    launches: () => launches
  }
}

it('shares a single launch between callers and stops after three successive crashes', async () => {
  const server = host()
  for (let i = 0; i < 3; i++) {
    expect(await Promise.all([server.reconnect(), server.reconnect()])).toEqual([true, true])
    server.crash()
  }
  expect(await server.reconnect()).toBe(false)
  expect(server.launches()).toBe(3)
})

it('drops a pending request when the registered distro changes while checking reachability', async () => {
  const server = host()
  const pending = server.reconnect()
  server.replaceDistro()
  expect(await pending).toBe(false)
  expect(server.launches()).toBe(0)
})
