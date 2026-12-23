import { randomUUID } from 'node:crypto'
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
  private readonly subscribers = new Set<Listener>()
  private readonly pending = new Map<string, (panes: SleptPanes | null) => void>()

  hasSingleWindow(): boolean {
    return this.subscribers.size === 1
  }

  subscribe(listener: Listener): () => void {
    this.subscribers.add(listener)
    return () => {
      this.subscribers.delete(listener)
      if (this.subscribers.size === 0) {
        this.cancelRequests()
      }
    }
  }

  publish(event: MoveEvent): void {
    for (const listener of this.subscribers) {
      try {
        listener(event)
      } catch {
        this.subscribers.delete(listener)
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
