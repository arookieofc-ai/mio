import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const park = vi.hoisted(() => ({ visible: true, listeners: new Set<() => void>() }))

vi.mock('@/lib/window-activity/window-park-visibility', () => ({
  getWindowParkVisible: () => park.visible,
  subscribeWindowParkVisibility: (onChange: () => void) => {
    park.listeners.add(onChange)
    return () => park.listeners.delete(onChange)
  }
}))

import { createPanelWatchdog } from './plugin-panel-watchdog'

function setParkVisible(visible: boolean): void {
  park.visible = visible
  for (const listener of park.listeners) {
    listener()
  }
}

describe('createPanelWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    park.visible = true
    park.listeners.clear()
  })

  afterEach(() => vi.useRealTimers())

  it('discards a parked probe and counts only unanswered windows after the new relay', async () => {
    const pings: number[] = []
    const onUnresponsive = vi.fn()
    const relay = Promise.withResolvers<void>()
    const watchdog = createPanelWatchdog({
      sendPing: (pingId) => {
        pings.push(pingId)
        return relay.promise
      },
      onUnresponsive,
      pingIntervalMs: 10_000,
      pongTimeoutMs: 5_000
    })
    watchdog.start()
    expect(pings).toEqual([0])

    // Hidden before the pong: a hidden window's answer is no evidence either way.
    setParkVisible(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onUnresponsive).not.toHaveBeenCalled()

    setParkVisible(true)
    expect(pings).toEqual([0, 1])
    watchdog.handlePong(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onUnresponsive).not.toHaveBeenCalled()
    relay.resolve()
    await vi.advanceTimersByTimeAsync(14_999)
    expect(onUnresponsive).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10)
    expect(onUnresponsive).toHaveBeenCalledTimes(1)
    expect(park.listeners.size).toBe(0)
    watchdog.stop()
  })
})
