import { describe, expect, it, vi } from 'vitest'
import type { WslDistroGateNote } from '../discovery/wsl-background-distro-gate'
import {
  WslDistroConfirmedStoppedError,
  WslDistroNotRunningError,
  WslDistroUnverifiableConnectError
} from './wsl-miod-connection-errors'
import { openWslConnectStopFence } from './wsl-miod-connect-stop-fence'

function fenceWithProof(state: 'running' | 'stopped' | 'unverifiable') {
  let listener: ((note: WslDistroGateNote) => void) | null = null
  const readRunningState = vi.fn(async () => state)
  const fence = openWslConnectStopFence(
    'Ubuntu',
    (next) => {
      listener = next
      return () => {}
    },
    readRunningState
  )
  return {
    fence,
    readRunningState,
    stop: (seen?: boolean) =>
      listener?.({ kind: 'stopped', distro: 'Ubuntu', ...(seen ? { seen: true } : {}) })
  }
}

describe('openWslConnectStopFence', () => {
  it('lets a command continue after an unproven stop note when the distro is running', async () => {
    const { fence, readRunningState, stop } = fenceWithProof('running')
    stop()
    expect(() => fence.assertMaySpawn()).toThrow(WslDistroUnverifiableConnectError)

    await expect(fence.proveRunning()).resolves.toBeUndefined()
    expect(readRunningState).toHaveBeenCalledOnce()
    expect(() => fence.assertMaySpawn()).not.toThrow()
    fence.dispose()
  })

  it('latches a proven stop only after the running list omits the distro', async () => {
    const { fence, stop } = fenceWithProof('stopped')
    stop()

    await expect(fence.proveRunning()).rejects.toBeInstanceOf(WslDistroConfirmedStoppedError)
    expect(() => fence.assertNotStopped()).toThrow(WslDistroNotRunningError)
    fence.dispose()
  })

  it('does not spend a running-list read on a note that already proves the stop', async () => {
    const { fence, readRunningState, stop } = fenceWithProof('running')
    stop(true)

    await expect(fence.proveRunning()).rejects.toBeInstanceOf(WslDistroNotRunningError)
    expect(readRunningState).not.toHaveBeenCalled()
    fence.dispose()
  })

  it('leaves the verdict open when WSL cannot answer the proof read', async () => {
    const { fence, stop } = fenceWithProof('unverifiable')
    stop()

    await expect(fence.proveRunning()).rejects.toBeInstanceOf(WslDistroUnverifiableConnectError)
    expect(() => fence.assertNotStopped()).not.toThrow()
    fence.dispose()
  })
})
