import { randomUUID } from 'node:crypto'
import type {
  ProjectMovePauseRequest,
  ProjectMovePauseResponse
} from '../../../shared/project/move/project-move-pause'
import type { WorkspaceSleepNotice } from '../../../shared/workspace/lifecycle/workspace-sleep'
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
  | { type: 'pause'; request: ProjectMovePauseRequest }
  | { type: 'sleep'; notice: WorkspaceSleepNotice }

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

  private readonly pauses = new Map<string, (reply: ProjectMovePauseResponse | null) => void>()

  hasSingleWindow(): boolean {
    return this.subscribers.size === 1
  }

  subscribe(connectionId: string | undefined, listener: Listener): () => void {
    this.subscribers.set(listener, { connectionId, rewritten: new Set() })
    if (!this.hasSingleWindow()) {
      this.cancelRequests()
    }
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

  private isOnlyWindow(connectionId: string | undefined): boolean {
    return (
      !!connectionId &&
      this.hasSingleWindow() &&
      this.subscribers.values().next().value?.connectionId === connectionId
    )
  }

  answer(connectionId: string | undefined, requestId: string, panes: SleptPanes): void {
    if (this.isOnlyWindow(connectionId)) {
      this.pending.get(requestId)?.(panes)
    }
  }

  answerPause(connectionId: string | undefined, response: ProjectMovePauseResponse): void {
    if (this.isOnlyWindow(connectionId)) {
      this.pauses.get(response.requestId)?.(response)
    }
  }

  // Keep the original subscription across the sleep, even if another page reconnects.
  pauseWindow() {
    const listener = this.subscribers.keys().next().value
    if (!listener || !this.hasSingleWindow()) {
      throw new Error('wsl_move_window_unavailable')
    }
    const subscription = this.subscribers.get(listener)
    const attached = () => this.subscribers.get(listener) === subscription
    const send = (event: MoveEvent) => {
      if (attached()) {
        try {
          listener(event)
        } catch {
          this.subscribers.delete(listener)
          this.cancelRequests()
        }
      }
    }
    const request = (message: ProjectMovePauseRequest): Promise<ProjectMovePauseResponse> => {
      if (!attached() || !this.hasSingleWindow() || this.pauses.has(message.requestId)) {
        return Promise.reject(new Error('wsl_move_window_unavailable'))
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(null), 30_000)
        const finish = (reply: ProjectMovePauseResponse | null) => {
          clearTimeout(timer)
          this.pauses.delete(message.requestId)
          if (!reply || !attached() || !this.hasSingleWindow()) {
            reject(new Error('wsl_move_window_unavailable'))
          } else if (reply.phase === 'error') {
            reject(new Error(reply.error))
          } else if (reply.phase !== message.phase) {
            reject(new Error('project_move_pause_bad_response'))
          } else {
            resolve(reply)
          }
        }
        this.pauses.set(message.requestId, finish)
        send({ type: 'pause', request: message })
      })
    }
    return {
      request,
      notify: (notice: WorkspaceSleepNotice) => send({ type: 'sleep', notice }),
      release: (message: Extract<ProjectMovePauseRequest, { phase: 'release' }>) =>
        send({ type: 'pause', request: message })
    }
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
    for (const finish of this.pauses.values()) {
      finish(null)
    }
    for (const finish of this.pending.values()) {
      finish(null)
    }
  }

  dispose(): void {
    this.subscribers.clear()
    this.cancelRequests()
  }
}
