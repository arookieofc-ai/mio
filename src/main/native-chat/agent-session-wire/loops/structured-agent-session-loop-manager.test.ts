import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_LOOP_EXPIRY_MS } from '../../../../shared/agent-session/session-loops/agent-session-loop-types'
import { StructuredAgentSessionLoopManager } from './structured-agent-session-loop-manager'

describe('StructuredAgentSessionLoopManager', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T00:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs concurrent loops at independent intervals down to 1s and defers while busy until idle', async () => {
    let busy = false
    const sent: string[] = []
    const manager = new StructuredAgentSessionLoopManager({
      now: () => Date.now(),
      isSessionBusy: async () => busy,
      isSessionClosed: () => false,
      dispatchPrompt: async (_sessionId, loop) => {
        sent.push(`${loop.id}:${loop.prompt}`)
        return 'sent'
      }
    })

    const first = manager.execute('s-1', { action: 'create', intervalMs: 1_000, prompt: 'fast' })
    const second = manager.execute('s-1', { action: 'create', intervalMs: 3_000, prompt: 'slow' })
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(manager.list('s-1').map((l) => l.id)).toEqual(['loop-1', 'loop-2'])

    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['loop-1:fast'])
    manager.onSessionActivityChanged('s-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['loop-1:fast', 'loop-2:slow'])
    sent.length = 0

    // While session is busy, ticks mark pendingWhileBusy instead of sending duplicate turns.
    busy = true
    await vi.advanceTimersByTimeAsync(3_000)
    expect(sent).toEqual([])
    expect(manager.list('s-1').every((l) => l.pendingWhileBusy)).toBe(true)

    // When idle returns, one due loop fires immediately; the next fires on the subsequent idle wake.
    busy = false
    manager.onSessionActivityChanged('s-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['loop-1:fast'])

    manager.onSessionActivityChanged('s-1')
    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['loop-1:fast', 'loop-2:slow'])

    manager.dispose()
  })

  it('supports pause, resume, selective stop, clearSession, and 3-day auto-expiry', async () => {
    const sent: string[] = []
    const manager = new StructuredAgentSessionLoopManager({
      now: () => Date.now(),
      isSessionBusy: async () => false,
      isSessionClosed: () => false,
      dispatchPrompt: async (_sessionId, loop) => {
        sent.push(loop.id)
        return 'sent'
      }
    })

    manager.execute('s-1', { action: 'create', intervalMs: 5_000, prompt: 'first' })
    manager.execute('s-1', { action: 'create', intervalMs: 5_000, prompt: 'second' })

    const paused = manager.execute('s-1', { action: 'pause', loopId: 'loop-1' })
    expect(paused.ok).toBe(true)
    expect(manager.list('s-1').find((l) => l.id === 'loop-1')?.status).toBe('paused')

    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['loop-2'])

    manager.execute('s-1', { action: 'resume', loopId: 'loop-1' })
    manager.execute('s-1', { action: 'stop', loopId: 'loop-2' })
    expect(manager.list('s-1').map((l) => l.id)).toEqual(['loop-1'])

    // Auto-expires after 3 days.
    vi.setSystemTime(Date.now() + AGENT_SESSION_LOOP_EXPIRY_MS + 1)
    expect(manager.list('s-1')).toEqual([])

    manager.execute('s-2', { action: 'create', intervalMs: 5_000, prompt: 'bye' })
    manager.clearSession('s-2')
    expect(manager.list('s-2')).toEqual([])

    manager.dispose()
  })

  it('uses the latest prompt after a busy check and preserves the schedule on edit', async () => {
    const sent: string[] = []
    let finishCheck!: (busy: boolean) => void
    const manager = new StructuredAgentSessionLoopManager({
      now: () => Date.now(),
      isSessionBusy: () =>
        new Promise((resolve) => {
          finishCheck = resolve
        }),
      isSessionClosed: () => false,
      dispatchPrompt: async (_sessionId, loop) => {
        sent.push(loop.prompt)
        return 'sent'
      }
    })
    manager.execute('s-1', { action: 'create', intervalMs: 60_000, prompt: 'old' })
    const edit = (prompt: string) =>
      manager.execute('s-1', { action: 'edit', loopId: 'loop-1', prompt })
    await vi.advanceTimersByTimeAsync(0)
    edit('updated')
    finishCheck(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(sent).toEqual(['updated'])
    const [scheduled] = manager.list('s-1')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(edit('next').loops).toEqual([{ ...scheduled, prompt: 'next' }])
    manager.execute('s-1', { action: 'pause' })
    const [paused] = manager.list('s-1')
    expect(edit('later').loops).toEqual([{ ...paused, prompt: 'later' }])
    manager.dispose()
  })

  it('retries failed dispatches quickly and resumes the regular interval after success', async () => {
    let attempts = 0
    const errors: unknown[] = []
    const manager = new StructuredAgentSessionLoopManager({
      now: () => Date.now(),
      isSessionBusy: async () => false,
      isSessionClosed: () => false,
      dispatchPrompt: async () => {
        attempts += 1
        return attempts === 1 ? 'failed' : 'sent'
      },
      onError: (_sessionId, error) => {
        errors.push(error)
      }
    })

    manager.execute('s-1', { action: 'create', intervalMs: 10_000, prompt: 'retry me' })

    await vi.advanceTimersByTimeAsync(0)

    const afterFailure = manager.list('s-1')[0]
    expect(attempts).toBe(1)
    expect(errors).toEqual([])
    expect(afterFailure).toMatchObject({
      runCount: 0,
      lastTriggeredAt: null,
      pendingWhileBusy: false,
      nextRunAt: Date.now() + 5_000
    })

    await vi.advanceTimersByTimeAsync(4_999)
    expect(attempts).toBe(1)

    await vi.advanceTimersByTimeAsync(1)

    const afterRetry = manager.list('s-1')[0]
    expect(attempts).toBe(2)
    expect(afterRetry).toMatchObject({
      runCount: 1,
      lastTriggeredAt: Date.now(),
      nextRunAt: Date.now() + 10_000
    })

    manager.dispose()
  })

  it('retries when dispatchPrompt throws and reports the error', async () => {
    let attempts = 0
    const error = new Error('temporary dispatch failure')
    const errors: unknown[] = []
    const manager = new StructuredAgentSessionLoopManager({
      now: () => Date.now(),
      isSessionBusy: async () => false,
      isSessionClosed: () => false,
      dispatchPrompt: async () => {
        attempts += 1
        if (attempts === 1) {
          throw error
        }
        return 'sent'
      },
      onError: (_sessionId, receivedError) => {
        errors.push(receivedError)
      }
    })

    manager.execute('s-1', { action: 'create', intervalMs: 10_000, prompt: 'retry errors' })

    await vi.advanceTimersByTimeAsync(0)

    expect(attempts).toBe(1)
    expect(errors).toEqual([error])
    expect(manager.list('s-1')[0]).toMatchObject({
      runCount: 0,
      lastTriggeredAt: null,
      nextRunAt: Date.now() + 5_000
    })

    await vi.advanceTimersByTimeAsync(5_000)

    expect(attempts).toBe(2)
    expect(manager.list('s-1')[0]).toMatchObject({
      runCount: 1,
      lastTriggeredAt: Date.now(),
      nextRunAt: Date.now() + 10_000
    })

    manager.dispose()
  })
})
