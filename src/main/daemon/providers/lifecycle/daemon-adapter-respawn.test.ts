import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const trackMock = vi.hoisted(() => vi.fn())
vi.mock('../../../telemetry/client', () => ({
  track: trackMock
}))

import { takeLastDaemonExit, watchLaunchedDaemonExit } from '../../launch/daemon-exit-record'
import { DaemonCrashLoopError, DaemonRespawnThrottle } from '../../launch/daemon-respawn-throttle'
import { DaemonSpawner, type DaemonProcessHandle } from '../../launch/daemon-spawner'
import type { DaemonReplaceReason } from '../../../../shared/telemetry/daemon-lifecycle-telemetry'
import { createDaemonAdapterRespawnHandler } from './daemon-adapter-respawn'
import { runCoalescedDaemonRestart } from './daemon-restart-state'

const DIED_EVENT = [
  'daemon_lifecycle',
  { transition: 'retired', reason: 'died_respawn', live_session_count_bucket: 'unknown' }
]

describe('createDaemonAdapterRespawnHandler gating invariants', () => {
  const dirs: string[] = []

  afterEach(() => {
    trackMock.mockReset()
    takeLastDaemonExit()
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function makeRuntimeDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'mio-adapter-respawn-'))
    dirs.push(dir)
    return dir
  }

  it('keeps the live handle when replacement is throttled and passes the cause only on admission', async () => {
    const reasons: (DaemonReplaceReason | undefined)[] = []
    let launchCalls = 0
    const spawner = new DaemonSpawner({
      runtimeDir: makeRuntimeDir(),
      respawnThrottle: new DaemonRespawnThrottle({ maxAttempts: 1, windowMs: 60_000 }),
      launcher: async (_socket, _token, _pid, _nonce, replaceReason) => {
        launchCalls++
        reasons.push(replaceReason)
        return { shutdown: async () => {} }
      }
    })
    await spawner.ensureRunning()
    const initialHandle = spawner.getHandle()
    const respawn = createDaemonAdapterRespawnHandler(spawner)

    await expect(respawn('stale_bundle')).rejects.toBeInstanceOf(DaemonCrashLoopError)
    expect(launchCalls).toBe(1)
    expect(spawner.getHandle()).toBe(initialHandle)

    spawner.resetRespawnWindow()
    await respawn('stale_bundle')
    expect(launchCalls).toBe(2)
    expect(reasons).toEqual([undefined, 'stale_bundle'])
    expect(spawner.getHandle()).not.toBe(initialHandle)
  })

  it('emits died_respawn once per death, only after admission, and suppresses it during restart', async () => {
    let nowMs = 1_000
    let failLaunch = false
    let launchCalls = 0
    const spawner = new DaemonSpawner({
      runtimeDir: makeRuntimeDir(),
      respawnThrottle: new DaemonRespawnThrottle({
        maxAttempts: 2,
        windowMs: 60_000,
        now: () => nowMs
      }),
      launcher: async (): Promise<DaemonProcessHandle> => {
        launchCalls++
        if (failLaunch) {
          throw new Error('spawn failed')
        }
        return { shutdown: async () => {} }
      }
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await spawner.ensureRunning()
      const respawn = createDaemonAdapterRespawnHandler(spawner)

      const childA = new EventEmitter()
      watchLaunchedDaemonExit(childA, 1001)
      childA.emit('exit', 1, null)
      warnSpy.mockClear()

      failLaunch = true
      await expect(respawn('daemon_died')).rejects.toThrow('spawn failed')
      expect(trackMock.mock.calls).toEqual([DIED_EVENT])
      expect(warnSpy).toHaveBeenCalledWith(
        '[daemon] Daemon process died (pid 1001, code 1) — respawning'
      )
      expect(warnSpy).toHaveBeenCalledTimes(1)

      await expect(respawn('daemon_died')).rejects.toBeInstanceOf(DaemonCrashLoopError)
      expect(trackMock).toHaveBeenCalledTimes(1)
      expect(warnSpy).toHaveBeenCalledTimes(1)

      nowMs += 60_000
      failLaunch = false
      await respawn('daemon_died')
      expect(launchCalls).toBe(3)
      expect(trackMock).toHaveBeenCalledTimes(1)

      const childB = new EventEmitter()
      watchLaunchedDaemonExit(childB, 1002)
      childB.emit('exit', 2, null)
      warnSpy.mockClear()

      const gate = Promise.withResolvers<void>()
      const restart = runCoalescedDaemonRestart(async () => {
        await gate.promise
        return { killedCount: 0 }
      })
      await respawn('daemon_died')
      expect(trackMock).toHaveBeenCalledTimes(1)
      expect(warnSpy).toHaveBeenCalledWith(
        '[daemon] Daemon process died (pid 1002, code 2) — respawning'
      )
      gate.resolve()
      await restart
      nowMs += 60_000

      await respawn('daemon_died')
      expect(trackMock.mock.calls.at(-1)).toEqual(DIED_EVENT)
      expect(trackMock).toHaveBeenCalledTimes(2)
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('emits no died_respawn when the replacement launch is denied admission', async () => {
    const spawner = new DaemonSpawner({
      runtimeDir: makeRuntimeDir(),
      respawnThrottle: new DaemonRespawnThrottle({ maxAttempts: 1, windowMs: 60_000 }),
      launcher: async () => ({ shutdown: async () => {} })
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      await spawner.ensureRunning()
      const child = new EventEmitter()
      watchLaunchedDaemonExit(child, 1004)
      child.emit('exit', 4, null)
      warnSpy.mockClear()

      const respawn = createDaemonAdapterRespawnHandler(spawner)
      await expect(respawn('daemon_died')).rejects.toBeInstanceOf(DaemonCrashLoopError)
      expect(trackMock).not.toHaveBeenCalled()
      expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('— respawning'))
    } finally {
      warnSpy.mockRestore()
    }
  })
})
