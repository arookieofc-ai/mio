import {
  PANEL_WATCHDOG_PING_INTERVAL_MS,
  PANEL_WATCHDOG_PONG_TIMEOUT_MS
} from '../../../../../../shared/plugins/frames/plugin-frame-bridge'
import {
  getWindowParkVisible,
  subscribeWindowParkVisibility
} from '@/lib/window-activity/window-park-visibility'
import { yieldToEventLoop } from '../../../../../../shared/concurrency/event-loop-yield'

const LATE_DEADLINE_GRACE_MS = 1_000
const UNANSWERED_PING_LIMIT = 3

export type PanelWatchdogOptions = {
  sendPing: (pingId: number) => Promise<void> | void
  onUnresponsive: () => void
  pingIntervalMs?: number
  pongTimeoutMs?: number
}

export type PanelWatchdog = {
  start(): void
  stop(): void
  handlePong(pingId: number): void
}

export function createPanelWatchdog(options: PanelWatchdogOptions): PanelWatchdog {
  const pingIntervalMs = options.pingIntervalMs ?? PANEL_WATCHDOG_PING_INTERVAL_MS
  const pongTimeoutMs = options.pongTimeoutMs ?? PANEL_WATCHDOG_PONG_TIMEOUT_MS
  let pingTimer: ReturnType<typeof setTimeout> | null = null
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null
  let nextPingId = 0
  let awaitedPingId: number | null = null
  let unansweredPings = 0
  let active = false
  let generation = 0
  let unsubscribeVisibility: (() => void) | null = null

  const clearDeadline = (): void => {
    if (deadlineTimer !== null) {
      clearTimeout(deadlineTimer)
      deadlineTimer = null
    }
  }

  const clearPingTimer = (): void => {
    if (pingTimer !== null) {
      clearTimeout(pingTimer)
      pingTimer = null
    }
  }

  const clearProbe = (): void => {
    clearDeadline()
    awaitedPingId = null
    unansweredPings = 0
  }

  const stop = (): void => {
    active = false
    generation += 1
    unsubscribeVisibility?.()
    unsubscribeVisibility = null
    clearPingTimer()
    clearProbe()
  }

  const scheduleNextPing = (): void => {
    clearPingTimer()
    if (!active) {
      return
    }
    const scheduledGeneration = generation
    pingTimer = setTimeout(() => {
      pingTimer = null
      if (!active || generation !== scheduledGeneration) {
        return
      }
      void ping()
      scheduleNextPing()
    }, pingIntervalMs)
  }

  const relayPing = async (pingId: number): Promise<void> => {
    try {
      await options.sendPing(pingId)
    } catch {
      // A failed relay counts as an unanswered probe.
    }
  }

  const armDeadline = (pingId: number): void => {
    const armedAt = performance.now()
    deadlineTimer = setTimeout(() => void onDeadline(pingId, armedAt), pongTimeoutMs)
  }

  const onDeadline = async (pingId: number, armedAt: number): Promise<void> => {
    deadlineTimer = null
    const late = performance.now() - armedAt > pongTimeoutMs + LATE_DEADLINE_GRACE_MS
    // Give pongs queued behind stalled IPC or a throttled renderer a chance to arrive.
    await relayPing(pingId)
    await yieldToEventLoop()
    if (awaitedPingId !== pingId) {
      return
    }
    if (!late) {
      unansweredPings += 1
    }
    if (unansweredPings < UNANSWERED_PING_LIMIT) {
      armDeadline(pingId)
      return
    }
    stop()
    options.onUnresponsive()
  }

  const ping = async (): Promise<void> => {
    if (!active || awaitedPingId !== null) {
      // A ping is already outstanding; its deadline will fire first.
      return
    }
    // Pause hidden pings; use park visibility because macOS can wedge raw visibilityState at hidden indefinitely.
    if (!getWindowParkVisible()) {
      return
    }
    const pingId = nextPingId++
    awaitedPingId = pingId
    await relayPing(pingId)
    if (awaitedPingId === pingId) {
      armDeadline(pingId)
    }
  }

  return {
    start() {
      if (active) {
        return
      }
      // StrictMode restarts effects after cleanup; stopped watchdogs must support reuse.
      generation += 1
      active = true
      // Ping immediately on resume instead of waiting out the interval that kept ticking while hidden.
      unsubscribeVisibility = subscribeWindowParkVisibility(() => {
        if (getWindowParkVisible()) {
          void ping()
          return
        }
        // A probe straddling a hide is judged by the resume ping instead.
        clearProbe()
      })
      void ping()
      scheduleNextPing()
    },
    stop,
    handlePong(pingId) {
      if (active && pingId === awaitedPingId) {
        clearProbe()
      }
    }
  }
}
