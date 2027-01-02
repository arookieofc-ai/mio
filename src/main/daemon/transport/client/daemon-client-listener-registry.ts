import { addDaemonListener } from '../../observability/daemon-listener-registry'

// Track registrations separately so each disposer removes only its own copy of a repeated listener.
export class DaemonClientListeners<T> {
  private listeners: T[] = []

  add(listener: T): () => void {
    return addDaemonListener(this.listeners, listener)
  }

  each(visit: (listener: T) => void): void {
    for (const listener of this.listeners) {
      visit(listener)
    }
  }

  /** Each listener runs alone: one that throws never stops the rest, or fails its caller. */
  eachIsolated(visit: (listener: T) => void): void {
    for (const listener of this.listeners) {
      try {
        visit(listener)
      } catch {
        // A watcher's failure stays its own.
      }
    }
  }
}
