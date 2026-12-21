import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAgentSessionOperationTimestamp } from '../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import { getStructuredSessionLoopManager } from './structured-agent-session-loop-wiring'

describe('structured agent session loop wiring', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T00:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('dispatches with an operation id accepted by command admission', async () => {
    let clientOperationId: string | undefined
    const send = vi.fn(
      async (_caller: unknown, mutation: { envelope: { clientOperationId: string } }) => {
        clientOperationId = mutation.envelope.clientOperationId
        return { ok: true, value: {} }
      }
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fake only needs the host members read by loop wiring.
    const host = {
      deps: {
        now: () => Date.now(),
        store: {
          getRecord: () => ({ lease: { runtimeFence: 7 } })
        }
      },
      publishedWork: () => null,
      currentWork: async () => null,
      send,
      subscribeStatus: vi.fn()
    } as unknown as StructuredAgentSessionHost

    const manager = getStructuredSessionLoopManager(host)
    manager.execute('session-1', { action: 'create', intervalMs: 1_000, prompt: 'wake me' })

    await vi.advanceTimersByTimeAsync(1_000)

    expect(send).toHaveBeenCalledTimes(1)
    expect(clientOperationId).toMatch(/^\d{13}-[0-9a-f]{32}$/)
    expect(parseAgentSessionOperationTimestamp(clientOperationId!)).toBe(Date.now())

    manager.dispose()
  })
})
