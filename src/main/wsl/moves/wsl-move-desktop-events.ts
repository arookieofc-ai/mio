import { randomUUID } from 'node:crypto'
import type { PersistedUIState } from '../../../shared/mio-profiles/persisted-ui-state-types'
import type {
  WslMoveProgressEvent,
  WslMoveRequest
} from '../../../shared/wsl-move/wsl-move-driver-types'
import type { WslMoveOrchestratorRecord } from '../../../shared/wsl-move/wsl-move-orchestrator-types'

type SleptPanes = NonNullable<WslMoveRequest['sleptPanes']>
type MoveEvent =
  | { type: 'orchestrator'; records: WslMoveOrchestratorRecord[] }
  | { type: 'progress'; progress: WslMoveProgressEvent }
  | { type: 'sleptPanes'; requestId: string }

type Listener = (event: MoveEvent) => void

export class WslMoveDesktopEvents {
  private readonly subscribers = new Map<
    Listener,
    {
      connectionId: string | undefined
      rewritten: Set<string>
    }
  >()
  private readonly pending = new Map<string, (panes: SleptPanes | null) => void>()

  hasSingleWindow(): boolean {
    return this.subscribers.size === 1
  }

  subscribe(connectionId: string | undefined, listener: Listener): () => void {
    this.subscribers.set(listener, { connectionId, rewritten: new Set() })
    return () => {
      this.subscribers.delete(listener)
      this.cancelRequests()
    }
  }

  // A page awaiting a checkpointed reload still saves the pre-move routing fields.
  holdRewrittenFields(keys: string[]): void {
    for (const { rewritten } of this.subscribers.values()) {
      for (const key of keys) {
        rewritten.add(key)
      }
    }
  }

  filterUiUpdates(
    connectionId: string | undefined,
    updates: Partial<PersistedUIState>
  ): Partial<PersistedUIState> {
    for (const subscriber of this.subscribers.values()) {
      if (subscriber.connectionId === connectionId && subscriber.rewritten.size > 0) {
        return Object.fromEntries(
          Object.entries(updates).filter(([key]) => !subscriber.rewritten.has(key))
        )
      }
    }
    return updates
  }

  publish(event: MoveEvent): void {
    for (const listener of this.subscribers.keys()) {
      try {
        listener(event)
      } catch {
        this.subscribers.delete(listener)
        this.cancelRequests()
      }
    }
  }

  answer(requestId: string, panes: SleptPanes): void {
    this.pending.get(requestId)?.(panes)
  }

  requestSleptPanes(): Promise<SleptPanes> {
    if (this.subscribers.size !== 1) {
      return Promise.reject(new Error('wsl_move_window_unavailable'))
    }
    const requestId = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(null), 5_000)
      const finish = (panes: SleptPanes | null) => {
        clearTimeout(timer)
        this.pending.delete(requestId)
        if (panes === null || this.subscribers.size !== 1) {
          reject(new Error('wsl_move_window_unavailable'))
        } else {
          resolve(panes)
        }
      }
      this.pending.set(requestId, finish)
      this.publish({ type: 'sleptPanes', requestId })
    })
  }

  private cancelRequests(): void {
    for (const finish of this.pending.values()) {
      finish(null)
    }
  }

  dispose(): void {
    this.subscribers.clear()
    this.cancelRequests()
  }
}
