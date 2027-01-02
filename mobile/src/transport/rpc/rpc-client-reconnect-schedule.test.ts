import { expect, it, vi } from 'vitest'
import {
  RPC_RECONNECT_ATTEMPT_LIMIT,
  RpcClientReconnectSchedule
} from './rpc-client-reconnect-schedule'
import { recordSocketDeadlineAppState } from '../connection/socket-deadline-clock'

it('gives a dormant Tailscale host a separate retry on app return', () => {
  vi.useFakeTimers()
  const reconnect = new RpcClientReconnectSchedule({
    tailnetEndpoint: true,
    openConnection: () => {},
    rejectConnectWaiters: () => {},
    emitLog: () => {}
  })
  try {
    for (let attempt = 0; attempt < RPC_RECONNECT_ATTEMPT_LIMIT; attempt++) {
      reconnect.schedule()
      vi.advanceTimersToNextTimer()
    }

    reconnect.schedule()
    expect(reconnect.canRetryFromHint('network-change', 0)).toBe(false)
    expect(reconnect.canRetryFromHint('app-resume', 0)).toBe(true)
    reconnect.redialNow('app-resume', false)
    reconnect.schedule()

    expect(reconnect.canRetryFromHint('app-resume', 0)).toBe(false)
    expect(reconnect.canRetryFromHint('focus', 0)).toBe(true)
  } finally {
    reconnect.cancel()
    vi.useRealTimers()
  }
})

it('uses a fixed network-hint window and advances cold Tailscale hosts to dormancy', () => {
  vi.useFakeTimers()
  const retries: boolean[] = []
  const reconnect = new RpcClientReconnectSchedule({
    tailnetEndpoint: true,
    openConnection: () => {},
    rejectConnectWaiters: () => {},
    emitLog: () => {}
  })
  try {
    // Burn through 10 regular attempts, then drive the remaining failures via periodic network hints.
    for (let attempt = 0; attempt < 10; attempt++) {
      reconnect.schedule()
    }
    reconnect.retryAfterNetworkHint((followUp) => {
      retries.push(followUp)
      reconnect.redialNow('network-change', followUp)
    }, true)
    vi.advanceTimersByTime(200)
    reconnect.retryAfterNetworkHint((followUp) => {
      retries.push(followUp)
      reconnect.redialNow('network-change', followUp)
    }, false)
    vi.advanceTimersByTime(4_000) // follow-up fires
    reconnect.schedule() // attempt 10 -> 11

    // A later Tailscale toggle while waiting in backoff must not slide the window forever; it fires at t=30s.
    vi.advanceTimersByTime(20_800) // t=25s
    reconnect.retryAfterNetworkHint((followUp) => {
      retries.push(followUp)
      reconnect.redialNow('network-change', followUp)
    }, true)
    vi.advanceTimersByTime(2_000) // t=27s
    reconnect.retryAfterNetworkHint((followUp) => {
      retries.push(followUp)
      reconnect.redialNow('network-change', followUp)
    }, true)
    expect(retries).toEqual([false, true])

    vi.advanceTimersByTime(3_000) // t=30s fixed boundary
    expect(retries).toEqual([false, true, false])
    reconnect.schedule() // attempt 11 -> 12 (dormant)
    expect(reconnect.getAttempt()).toBe(RPC_RECONNECT_ATTEMPT_LIMIT)
    expect(reconnect.canRetryFromHint('network-change', 0)).toBe(false)
  } finally {
    reconnect.cancel()
    vi.useRealTimers()
  }
})

it('arms one 4s follow-up on a single hint and cancels it on auth', () => {
  vi.useFakeTimers()
  const retries: boolean[] = []
  const noop = () => {}
  const reconnect = new RpcClientReconnectSchedule({
    tailnetEndpoint: false,
    openConnection: noop,
    rejectConnectWaiters: noop,
    emitLog: noop
  })
  const hint = (waitingInBackoff: boolean) =>
    reconnect.retryAfterNetworkHint((followUp) => retries.push(followUp), waitingInBackoff)
  try {
    hint(true)
    vi.advanceTimersByTime(6_000)
    hint(false)
    vi.advanceTimersByTime(4_000)
    expect(retries).toEqual([false, true, true])
    vi.advanceTimersByTime(30_000)
    retries.length = 0
    hint(true)
    reconnect.authenticated()
    vi.advanceTimersByTime(4_000)
    expect(retries).toEqual([false])
  } finally {
    reconnect.cancel()
    vi.useRealTimers()
  }
})

it('ignores network hints while backgrounded', () => {
  vi.useFakeTimers()
  const retries: boolean[] = []
  const noop = () => {}
  const reconnect = new RpcClientReconnectSchedule({
    tailnetEndpoint: false,
    openConnection: noop,
    rejectConnectWaiters: noop,
    emitLog: noop
  })
  try {
    recordSocketDeadlineAppState('background')
    reconnect.retryAfterNetworkHint((followUp) => retries.push(followUp), true)
    vi.advanceTimersByTime(10_000)
    expect([retries, vi.getTimerCount()]).toEqual([[], 0])
  } finally {
    recordSocketDeadlineAppState('active')
    reconnect.cancel()
    vi.useRealTimers()
  }
})
