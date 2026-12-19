// #46567: an miod that said it stopped idle stays down under visible work; a crash still relaunches.
import { describe, expect, it, vi } from 'vitest'
import { UNVERIFIABLE_MIOD_TERMINAL_CENSUS } from '../../../shared/remote-runtime/miod-lifecycle/miod-terminal-census'
import type { WslMiodConnection } from './wsl-miod-connection-types'
import type { WslMiodConnectionStatus } from './wsl-miod-connection-status'
import { WSL_MIOD_HEARTBEAT_MS } from './wsl-miod-liveness-state'
import { WslMiodLivenessSupervisor } from './wsl-miod-liveness-supervisor'

const DISTRO = 'Ubuntu'

function connection(pid: number): WslMiodConnection {
  return {
    distro: DISTRO,
    environmentId: 'wsl:ubuntu',
    localPort: 4000,
    remotePort: 5000,
    fullVersion: '1.0.0',
    pid,
    linuxUser: null,
    defaultLinuxUser: null,
    pairingOffer: '',
    deferredUpdate: null,
    close: async () => {}
  }
}

async function exitMiod(idleStopped: boolean, relaunchError?: Error) {
  let clock = 0
  let pid = 1
  let exitWatch: (code: number | null) => void = () => {}
  const published: WslMiodConnectionStatus['state'][] = []
  const launches: number[] = []
  let retired = false
  const supervisor = new WslMiodLivenessSupervisor({
    manager: {
      ensure: async () => {
        launches.push(pid)
        if (pid !== 1 && relaunchError) {
          throw relaunchError
        }
        return connection(pid)
      },
      get: () => (retired ? null : connection(pid)),
      publish: (_distro, status) => published.push(status.state),
      close: async () => {},
      retireListener: async () => {
        retired = true
      }
    },
    readRunning: async () => ({ status: 'confirmed', distros: [DISTRO] }),
    // Same distro boot; miod's pid changes once it exits.
    readIdentity: async () => ({ distroInstance: 'boot-1', miod: `miod-${pid}` }),
    openWatch: async () => ({
      signal: 'ready',
      onExit: (listener) => {
        exitWatch = listener
      },
      close: () => {},
      proving: () => true
    }),
    collectCensus: async () => UNVERIFIABLE_MIOD_TERMINAL_CENSUS,
    wasIdleStopped: () => idleStopped,
    hasUserVisibleWork: () => true,
    deferUntilRunning: () => {},
    monotonicNow: () => clock,
    schedule: (delayMs, task) => {
      let cancelled = false
      if (delayMs < WSL_MIOD_HEARTBEAT_MS) {
        queueMicrotask(() => {
          if (!cancelled) {
            clock += delayMs
            task()
          }
        })
      }
      return { cancel: () => (cancelled = true) }
    },
    random: () => 0
  })
  await supervisor.connect(DISTRO)
  launches.length = 0
  pid = 2
  exitWatch(0)
  await vi.waitFor(() => expect(published.some((state) => state !== 'reconnecting')).toBe(true))
  return { published, launches, retired: () => retired, supervisor }
}

describe('WSL liveness after miod exits with its workspace still open', () => {
  it('leaves an idle-stopped miod down', async () => {
    const { published, launches, supervisor } = await exitMiod(true)
    expect(new Set(published)).toEqual(new Set(['idle']))
    expect(launches).toEqual([])
    await supervisor.dispose()
  })

  it('relaunches one that crashed', async () => {
    const { published, launches, retired, supervisor } = await exitMiod(false)
    expect(published).toEqual(['reconnecting', 'ready'])
    expect(launches).toEqual([2])
    expect(retired()).toBe(false)
    await supervisor.dispose()
  })

  it('retires the dead bridge when recovery exhausts its retries', async () => {
    const { published, retired, supervisor } = await exitMiod(
      false,
      new Error('connection refused')
    )
    expect(published.at(-1)).toBe('failed')
    await vi.waitFor(() => expect(retired()).toBe(true))
    await supervisor.dispose()
  })
})
