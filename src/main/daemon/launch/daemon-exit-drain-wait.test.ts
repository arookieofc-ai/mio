import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../endpoint/identity/daemon-pid-identity', () => ({
  inspectDaemonProcessIdentity: vi.fn(),
  isNoSuchProcessError: (error: unknown) =>
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'ESRCH'
}))

import { inspectDaemonProcessIdentity } from '../endpoint/identity/daemon-pid-identity'
import { PROTOCOL_VERSION } from '../protocol/daemon-protocol-version'
import { getDaemonSocketPath, getDaemonTokenPath } from './daemon-spawner'
import { killStaleDaemon } from './daemon-stale-kill'

const tempDirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('killStaleDaemon missing-pidPath exit drain wait', () => {
  it('waits out a retiring daemon exit drain when the record vanished, and preserves an owner that stays live', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mio-exit-drain-'))
    tempDirs.push(dir)
    const socketPath = getDaemonSocketPath(dir, PROTOCOL_VERSION)
    const tokenPath = getDaemonTokenPath(dir, PROTOCOL_VERSION)
    const owner = {
      pid: 4242429,
      startedAtMs: 1_700_000_000_000,
      launchNonce: 'drain-nonce',
      entryPath: null,
      appVersion: null,
      linuxStartTicks: null,
      bootId: null,
      spawnerExecPath: null,
      cgroupUnit: null,
      processCeiling: null
    }
    const probeEndpoint = async () => 'missing' as const

    // 1) Retiring daemon is live on the first poll and exits on the next.
    vi.mocked(inspectDaemonProcessIdentity)
      .mockResolvedValueOnce('match')
      .mockResolvedValueOnce('mismatch')
    const drained = await killStaleDaemon(dir, socketPath, tokenPath, PROTOCOL_VERSION, {
      expectedOwner: owner,
      exitDrainWaitMs: 1_000,
      probeEndpoint
    })
    expect(drained).toEqual({ killed: false, liveOwnerSurvived: false })
    expect(inspectDaemonProcessIdentity).toHaveBeenCalledTimes(2)

    // 2) An owner that stays live past the drain still blocks replacement.
    vi.mocked(inspectDaemonProcessIdentity).mockReset()
    vi.mocked(inspectDaemonProcessIdentity).mockResolvedValue('match')
    const stuck = await killStaleDaemon(dir, socketPath, tokenPath, PROTOCOL_VERSION, {
      expectedOwner: owner,
      exitDrainWaitMs: 120,
      probeEndpoint
    })
    expect(stuck).toEqual({ killed: false, liveOwnerSurvived: true })
  })
})
