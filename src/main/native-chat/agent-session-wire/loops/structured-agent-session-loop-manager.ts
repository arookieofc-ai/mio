import type {
  AgentSessionLoopDescriptor,
  AgentSessionLoopOperation,
  AgentSessionLoopResult
} from '../../../../shared/agent-session/session-loops/agent-session-loop-types'
import { applySessionLoopOperation } from './structured-agent-session-loop-mutations'

const MAX_TIMEOUT_MS = 2_147_483_647
const LOOP_FAILURE_RETRY_DELAY_MS = 5_000

type LoopDispatchOutcome = 'sent' | 'busy' | 'closed' | 'failed'

export type StructuredAgentSessionLoopManagerDeps = {
  now: () => number
  isSessionBusy: (sessionId: string) => Promise<boolean>
  hasOpenSubagents?: (sessionId: string) => boolean
  isSessionClosed: (sessionId: string) => boolean
  dispatchPrompt: (
    sessionId: string,
    loop: AgentSessionLoopDescriptor
  ) => Promise<LoopDispatchOutcome>
  onError?: (sessionId: string, error: unknown) => void
}

type LoopSubscriber = (loops: AgentSessionLoopDescriptor[]) => void

function isDue(loop: AgentSessionLoopDescriptor, now: number): boolean {
  return (
    loop.status === 'active' &&
    loop.expiresAt > now &&
    (loop.pendingWhileBusy || (loop.nextRunAt !== null && loop.nextRunAt <= now))
  )
}

/**
 * Session-scoped recurring prompt scheduler hosted by the structured session runtime.
 * Uses one chained setTimeout across all sessions (no setInterval) and defers ticks while busy.
 */
export class StructuredAgentSessionLoopManager {
  private readonly loopsBySession = new Map<string, AgentSessionLoopDescriptor[]>()
  private readonly nextIdBySession = new Map<string, number>()
  private readonly subscribersBySession = new Map<string, Set<LoopSubscriber>>()
  private readonly inFlightSessions = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(private readonly deps: StructuredAgentSessionLoopManagerDeps) {}

  list(sessionId: string): AgentSessionLoopDescriptor[] {
    this.pruneExpiredForSession(sessionId, this.deps.now())
    return this.snapshot(sessionId)
  }

  execute(sessionId: string, operation: AgentSessionLoopOperation): AgentSessionLoopResult {
    const now = this.deps.now()
    this.pruneExpiredForSession(sessionId, now)
    const outcome = applySessionLoopOperation({
      sessionId,
      existing: this.loopsBySession.get(sessionId) ?? [],
      seq: this.nextIdBySession.get(sessionId) ?? 0,
      operation,
      now
    })
    if (outcome.changed) {
      this.nextIdBySession.set(sessionId, outcome.nextSeq)
      if (outcome.nextLoops.length === 0) {
        this.loopsBySession.delete(sessionId)
      } else {
        this.loopsBySession.set(sessionId, outcome.nextLoops)
      }
      this.notify(sessionId)
      this.reschedule()
    }
    return outcome.result
  }

  subscribe(sessionId: string, listener: LoopSubscriber): () => void {
    let set = this.subscribersBySession.get(sessionId)
    if (!set) {
      set = new Set()
      this.subscribersBySession.set(sessionId, set)
    }
    set.add(listener)
    listener(this.list(sessionId))
    return () => {
      const current = this.subscribersBySession.get(sessionId)
      if (!current) {
        return
      }
      current.delete(listener)
      if (current.size === 0) {
        this.subscribersBySession.delete(sessionId)
      }
    }
  }

  clearSession(sessionId: string): void {
    const hadLoops = (this.loopsBySession.get(sessionId)?.length ?? 0) > 0
    this.loopsBySession.delete(sessionId)
    this.nextIdBySession.delete(sessionId)
    if (hadLoops) {
      this.notify(sessionId)
    }
    this.reschedule()
  }

  /** Called when a session finishes a turn or prompt so busy-deferred loops fire once idle. */
  onSessionActivityChanged(sessionId: string): void {
    if (this.disposed) {
      return
    }
    const loops = this.loopsBySession.get(sessionId)
    if (!loops || !loops.some((loop) => loop.status === 'active' && loop.pendingWhileBusy)) {
      return
    }
    void this.processSession(sessionId)
  }

  dispose(): void {
    this.disposed = true
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.loopsBySession.clear()
    this.nextIdBySession.clear()
    this.subscribersBySession.clear()
    this.inFlightSessions.clear()
  }

  private snapshot(sessionId: string): AgentSessionLoopDescriptor[] {
    return (this.loopsBySession.get(sessionId) ?? []).map((loop) => ({ ...loop }))
  }

  private notify(sessionId: string): void {
    const listeners = this.subscribersBySession.get(sessionId)
    if (!listeners || listeners.size === 0) {
      return
    }
    const items = this.snapshot(sessionId)
    for (const listener of listeners) {
      listener(items)
    }
  }

  private pruneExpiredForSession(sessionId: string, now: number): boolean {
    const existing = this.loopsBySession.get(sessionId)
    if (!existing || existing.length === 0) {
      return false
    }
    const kept = existing.filter((loop) => loop.expiresAt > now)
    if (kept.length === existing.length) {
      return false
    }
    if (kept.length === 0) {
      this.loopsBySession.delete(sessionId)
    } else {
      this.loopsBySession.set(sessionId, kept)
    }
    this.notify(sessionId)
    return true
  }

  private reschedule(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.disposed) {
      return
    }
    let earliest: number | null = null
    for (const [sessionId, loops] of this.loopsBySession) {
      if (this.inFlightSessions.has(sessionId)) {
        continue
      }
      for (const loop of loops) {
        // Pending-while-busy loops wake via onSessionActivityChanged; only track their expiry here.
        const candidate =
          loop.status === 'active' && !loop.pendingWhileBusy && loop.nextRunAt !== null
            ? Math.min(loop.nextRunAt, loop.expiresAt)
            : loop.expiresAt
        if (earliest === null || candidate < earliest) {
          earliest = candidate
        }
      }
    }
    if (earliest === null) {
      return
    }
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, earliest - this.deps.now()))
    const handle = setTimeout(() => {
      this.timer = null
      void this.tick()
    }, delay)
    if (typeof handle === 'object' && 'unref' in handle && typeof handle.unref === 'function') {
      handle.unref()
    }
    this.timer = handle
  }

  private async tick(): Promise<void> {
    if (this.disposed) {
      return
    }
    const now = this.deps.now()
    for (const sessionId of Array.from(this.loopsBySession.keys())) {
      this.pruneExpiredForSession(sessionId, now)
      if (this.loopsBySession.has(sessionId)) {
        await this.processSession(sessionId)
      }
    }
    this.reschedule()
  }

  private async processSession(sessionId: string): Promise<void> {
    if (this.disposed || this.inFlightSessions.has(sessionId)) {
      return
    }
    const now = this.deps.now()
    this.pruneExpiredForSession(sessionId, now)
    const loops = this.loopsBySession.get(sessionId)
    if (!loops || loops.length === 0) {
      return
    }
    if (this.deps.isSessionClosed(sessionId)) {
      this.clearSession(sessionId)
      return
    }
    if (!loops.some((loop) => isDue(loop, now))) {
      return
    }

    this.inFlightSessions.add(sessionId)
    let dispatchedLoopId: string | undefined
    try {
      // Defer synchronously on live children, then recheck for spawns during the journal read.
      const busy =
        this.deps.hasOpenSubagents?.(sessionId) ||
        (await this.deps.isSessionBusy(sessionId)) ||
        this.deps.hasOpenSubagents?.(sessionId)
      // An edit, pause or stop may have landed during the busy check.
      const checkedAt = this.deps.now()
      const dueLoops = (this.loopsBySession.get(sessionId) ?? [])
        .filter((loop) => isDue(loop, checkedAt))
        .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0))
      // Dispatch one due loop per idle turn; other concurrent due loops wait for the next idle wake.
      const [first, ...rest] = dueLoops
      const pending = busy ? dueLoops : rest
      if (pending.length > 0) {
        this.markDuePending(
          sessionId,
          pending.map((loop) => loop.id)
        )
      }
      if (busy || !first) {
        return
      }
      dispatchedLoopId = first.id
      const outcome = await this.deps.dispatchPrompt(sessionId, { ...first })
      const finishedAt = this.deps.now()
      if (outcome === 'closed') {
        this.clearSession(sessionId)
        return
      }
      if (outcome === 'busy') {
        this.markDuePending(sessionId, [first.id])
        return
      }
      this.advanceLoop(sessionId, first.id, finishedAt, outcome === 'sent')
    } catch (error) {
      if (dispatchedLoopId) {
        this.advanceLoop(sessionId, dispatchedLoopId, this.deps.now(), false)
      }
      this.deps.onError?.(sessionId, error)
    } finally {
      this.inFlightSessions.delete(sessionId)
      this.reschedule()
    }
  }

  private markDuePending(sessionId: string, ids: readonly string[]): void {
    const existing = this.loopsBySession.get(sessionId)
    if (!existing) {
      return
    }
    const idSet = new Set(ids)
    let changed = false
    const updated = existing.map((loop) => {
      if (idSet.has(loop.id) && loop.status === 'active' && !loop.pendingWhileBusy) {
        changed = true
        return { ...loop, pendingWhileBusy: true }
      }
      return loop
    })
    if (changed) {
      this.loopsBySession.set(sessionId, updated)
      this.notify(sessionId)
    }
  }

  private advanceLoop(sessionId: string, loopId: string, at: number, sent: boolean): void {
    const existing = this.loopsBySession.get(sessionId)
    if (!existing) {
      return
    }
    let changed = false
    const updated = existing.map((loop) => {
      if (loop.id !== loopId || loop.status !== 'active') {
        return loop
      }
      changed = true
      return {
        ...loop,
        lastTriggeredAt: sent ? at : loop.lastTriggeredAt,
        runCount: sent ? loop.runCount + 1 : loop.runCount,
        pendingWhileBusy: false,
        nextRunAt:
          at + (sent ? loop.intervalMs : Math.min(LOOP_FAILURE_RETRY_DELAY_MS, loop.intervalMs))
      }
    })
    if (changed) {
      this.loopsBySession.set(sessionId, updated)
      this.notify(sessionId)
    }
  }
}
