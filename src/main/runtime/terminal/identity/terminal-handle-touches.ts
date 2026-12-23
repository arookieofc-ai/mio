/** Names the handle each identity write touches (null: any of them), and the pane leaves a graph drops,
 *  for owners waiting on a few handles. */
export class TerminalHandleTouches {
  private readonly listeners = new Set<(handle: string | null) => void>()
  private readonly leafListeners = new Set<(leafId: string) => void>()
  private readonly ptyListeners = new Set<(ptyId: string | null) => void>()

  listen(
    listener: (handle: string | null) => void,
    onLeafDropped: (leafId: string) => void
  ): () => void {
    this.listeners.add(listener)
    this.leafListeners.add(onLeafDropped)
    return () => {
      this.listeners.delete(listener)
      this.leafListeners.delete(onLeafDropped)
    }
  }

  listenPty(listener: (ptyId: string | null) => void): () => void {
    this.ptyListeners.add(listener)
    return () => void this.ptyListeners.delete(listener)
  }

  /** A PTY's liveness or handle binding changed. Null invalidates every PTY. */
  touchPty(ptyId: string | null | undefined): void {
    if (ptyId === undefined) {
      return
    }
    for (const listener of this.ptyListeners) {
      try {
        listener(ptyId)
      } catch {
        /* Bookkeeping must not refuse a terminal action. */
      }
    }
  }

  touchHandlePtys(previous: string | null | undefined, next: string | null): void {
    if (previous && previous !== next) {
      this.touchPty(previous)
    }
    if (next) {
      this.touchPty(next)
    }
  }

  /** False with no pending wait, so a graph replacement skips counting the leaves it kept. */
  get listening(): boolean {
    return this.listeners.size > 0
  }

  touch(handle: string | null | undefined): void {
    if (handle === undefined) {
      return
    }
    for (const listener of this.listeners) {
      listener(handle)
    }
  }

  /** A graph replacement that kept fewer leaves than it had names each leaving leaf and its handle. */
  leavesReplaced(
    previous: ReadonlyMap<string, { leafId: string }>,
    kept: number,
    next: ReadonlyMap<string, unknown>,
    bindings: ReadonlyMap<string, string>
  ): void {
    let dropped = this.listening ? previous.size - kept : 0
    for (const [key, leaf] of dropped > 0 ? previous : []) {
      if (!next.has(key)) {
        this.leafRemoved(leaf, bindings.get(key))
        if (--dropped === 0) {
          return
        }
      }
    }
  }

  leafRemoved(leaf: { leafId: string } | undefined, handle: string | undefined): void {
    if (leaf) {
      this.touch(handle)
      for (const listener of this.leafListeners) {
        listener(leaf.leafId)
      }
    }
  }

  leavesCleared(): void {
    this.touch(null)
  }
}
