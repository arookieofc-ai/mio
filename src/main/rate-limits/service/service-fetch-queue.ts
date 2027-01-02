import { RateLimitServiceProviderCycles } from './service-provider-cycles'

const FETCH_PRIORITY = ['full', 'codex', 'claude', 'grok', 'kimi'] as const
type FetchKind = (typeof FETCH_PRIORITY)[number]
type FetchCycle = (signal: AbortSignal) => Promise<void>

export abstract class RateLimitServiceFetchQueue extends RateLimitServiceProviderCycles {
  protected readonly queuedFetches = new Set<FetchKind>()

  protected async requestFetch(kind: FetchKind, options?: { force?: boolean }): Promise<void> {
    if (!this.isFetching) {
      return this.runFetchQueue(this.fetchCycle(kind, options?.force ?? false))
    }
    if (kind === 'kimi') {
      if (this.state.kimi === null) {
        this.queuedFetches.add(kind)
      } else {
        this.queuedFetches.delete(kind)
      }
      return
    }
    if (options?.force) {
      this.queuedFetches.add(kind)
      // Explicit refresh waits for its follow-up, even if more requests arrive during it.
      return new Promise<void>((resolve) => {
        this.fetchIdleResolvers.push(resolve)
      })
    }
  }

  private fetchCycle(kind: FetchKind, force: boolean): FetchCycle {
    switch (kind) {
      case 'full':
        return (signal) => this.runFetchAllCycle(signal, { force })
      case 'codex':
        return (signal) => this.runFetchCodexOnlyCycle(signal)
      case 'claude':
        return (signal) => this.runFetchClaudeOnlyCycle(signal, { force })
      case 'grok':
        return (signal) => this.runFetchGrokOnlyCycle(signal)
      case 'kimi':
        return (signal) => this.runFetchKimiOnlyCycle(signal)
    }
  }

  private async runFetchQueue(first: FetchCycle): Promise<void> {
    this.isFetching = true
    try {
      let cycle: FetchCycle | null = first
      while (cycle) {
        const signal = await this.runWithFetchAbortSignal(cycle)
        if (signal.aborted) {
          break
        }
        cycle = this.takeQueuedFetchCycle()
      }
    } finally {
      this.isFetching = false
      if (this.queuedFetches.size === 0) {
        this.resolveAndClearFetchIdleWaiters()
      }
    }
  }

  private takeQueuedFetchCycle(): FetchCycle | null {
    // Recheck priority after each cycle, regardless of request order.
    for (const kind of FETCH_PRIORITY) {
      if (!this.queuedFetches.delete(kind)) {
        continue
      }
      if (kind === 'kimi' && (this.state.kimi !== null || !this.shouldBackgroundPoll())) {
        return null
      }
      return this.fetchCycle(kind, true)
    }
    return null
  }

  protected abstract shouldBackgroundPoll(): boolean
}
