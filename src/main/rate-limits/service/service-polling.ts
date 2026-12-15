import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import { RateLimitServiceFetchQueue } from './service-fetch-queue'
import { startRepeatingTimer } from '../../lib/repeating-timer'
import {
  ACTIVE_FAILURE_REFETCH_MS,
  DEFERRED_STARTUP_ACTIVE_REFRESH_MS,
  INDIVIDUALLY_REFRESHABLE_PROVIDERS,
  MAX_ACTIVE_FAILURE_REFETCH_MS,
  MIN_REFETCH_MS,
  normalizePollingInterval,
  type ActiveProviderState,
  type ActiveRateLimitProvider,
  type ActiveWindowRefreshPlan
} from './service-types'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServicePolling extends RateLimitServiceFetchQueue {
  setKimiUsageEnabled(enabled: boolean): void {
    if (this.kimiUsageEnabled === enabled) {
      return
    }
    this.lastActiveFailureRetryAtByProvider.kimi = 0
    this.activeFailureStreakByProvider.kimi = 0
    if (!enabled) {
      this.kimiUsageAbortController.abort()
      this.missingKimiFetchQueued = false
      this.updateState({ ...this.state, kimi: providerDisabledUsageSnapshot('kimi') })
      return
    }
    this.kimiUsageAbortController = new AbortController()
    this.updateState({ ...this.state, kimi: null })
    if (this.shouldBackgroundPoll()) {
      void this.fetchKimiOnly().catch((error) =>
        console.warn('[rate-limits] Failed to refresh Kimi usage after enabling polling:', error)
      )
    }
  }

  private get kimiUsageEnabled(): boolean {
    return !this.kimiUsageAbortController.signal.aborted
  }

  setPollingInterval(ms: number): void {
    this.pollInterval = normalizePollingInterval(ms)
    if (this.timer) {
      this.stopTimer()
      this.startTimer()
    }
  }

  protected startTimer(): void {
    this.stopTimer()
    this.timer = startRepeatingTimer(() => {
      if (!this.shouldBackgroundPoll()) {
        return
      }
      return this.fetchAll()
    }, this.pollInterval)
  }

  protected stopTimer(): void {
    if (this.timer) {
      this.timer.stop()
      this.timer = null
    }
  }

  protected scheduleDeferredStartupRefresh(): void {
    this.clearDeferredStartupRefresh()
    this.deferredStartupRefreshTimer = setTimeout(() => {
      this.deferredStartupRefreshTimer = null
      void this.refreshIfWatched()
    }, DEFERRED_STARTUP_ACTIVE_REFRESH_MS)
  }

  protected clearDeferredStartupRefresh(): void {
    if (this.deferredStartupRefreshTimer) {
      clearTimeout(this.deferredStartupRefreshTimer)
      this.deferredStartupRefreshTimer = null
    }
  }

  protected shouldBackgroundPoll(): boolean {
    // Poll only while someone watches: a paired client's stream, or the focused desktop window.
    if (this.usageViewers > 0) {
      return true
    }
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return false
    }
    // UI-only polling pauses while inactive to save CLI/API budget; activation refreshes it.
    if (!this.mainWindow.isVisible?.() || this.mainWindow.isMinimized?.()) {
      return false
    }
    return this.mainWindow.isFocused?.() ?? false
  }

  protected getActiveProviderState(): ActiveProviderState[] {
    // Exhaustive provider keys prevent new providers from silently missing startup-error recovery.
    const byProvider: Record<ActiveRateLimitProvider, ProviderRateLimits | null> = {
      claude: this.state.claude,
      codex: this.state.codex,
      gemini: this.state.gemini,
      'opencode-go': this.state.opencodeGo,
      kimi: this.state.kimi,
      minimax: this.state.minimax,
      grok: this.state.grok,
      antigravity: this.state.antigravity,
      cursor: this.state.cursor,
      zcode: this.state.zcode,
      muse: this.state.muse
    }
    // A hidden Muse meter keeps an idle snapshot, which must not force a full refresh on every focus.
    const museEnabled = this.museUsageEnabledResolver?.() ?? true
    return Object.entries(byProvider)
      .filter(([provider]) => provider !== 'muse' || museEnabled)
      .filter(([provider]) => provider !== 'kimi' || this.kimiUsageEnabled)
      .filter(([provider]) => provider !== 'claude' || this.isClaudeOAuthUsageEnabled())
      .map(([provider, limits]) => ({
        provider: provider as ActiveRateLimitProvider,
        limits
      }))
  }

  /** When a provider's reading was last checked; Claude counts its last completed check. */
  protected providerCheckedAt(
    provider: ActiveRateLimitProvider,
    limits: ProviderRateLimits
  ): number | null {
    return provider === 'claude' ? this.lastClaudeCheckCompletedAt : limits.updatedAt
  }

  /** Whether a failing provider's backoff allows another automatic read now. */
  protected failureRetryDue(provider: ActiveRateLimitProvider, now: number): boolean {
    const throttleMs = INDIVIDUALLY_REFRESHABLE_PROVIDERS.has(provider)
      ? Math.min(
          ACTIVE_FAILURE_REFETCH_MS *
            2 ** Math.max(0, this.activeFailureStreakByProvider[provider] - 1),
          MAX_ACTIVE_FAILURE_REFETCH_MS
        )
      : MIN_REFETCH_MS
    return now - this.lastActiveFailureRetryAtByProvider[provider] >= throttleMs
  }

  protected getActiveWindowRefreshPlan(now: number): ActiveWindowRefreshPlan {
    const providers: ActiveRateLimitProvider[] = []
    for (const { provider, limits } of this.getActiveProviderState()) {
      if (provider === 'kimi' && !limits) {
        providers.push(provider)
        continue
      }
      if (!limits || limits.status === 'idle' || limits.status === 'fetching') {
        return { kind: 'full' }
      }
      if (limits.status === 'ok' || limits.status === 'unavailable') {
        if (this.shouldSkipAutomatedFetch(provider, limits)) {
          continue
        }
        const checkedAt = this.providerCheckedAt(provider, limits)
        if (checkedAt === null || now - checkedAt >= MIN_REFETCH_MS) {
          return { kind: 'full' }
        }
        continue
      }
      // Failed startup reads remain eligible for provider-throttled activation recovery.
      if (limits.status === 'error') {
        // Respect server Retry-After rather than spending budget and prolonging 429s.
        if (this.isRetryAfterActive(limits)) {
          continue
        }
        if (this.failureRetryDue(provider, now)) {
          providers.push(provider)
        }
      }
    }

    if (providers.length === 0) {
      return { kind: 'none' }
    }
    return { kind: 'providers', providers }
  }

  protected async runActiveWindowRefreshPlan(plan: ActiveWindowRefreshPlan): Promise<void> {
    if (plan.kind === 'none') {
      return
    }
    if (this.isFetching) {
      if (this.kimiUsageEnabled && this.state.kimi === null) {
        await this.fetchKimiOnly()
      }
      return
    }
    if (plan.kind === 'full') {
      const now = Date.now()
      for (const { provider, limits } of this.getActiveProviderState()) {
        if (limits?.status === 'error') {
          this.lastActiveFailureRetryAtByProvider[provider] = now
        }
      }
      await this.fetchAll()
      return
    }

    const now = Date.now()
    for (const provider of plan.providers) {
      if (provider !== 'kimi' || this.state.kimi?.status === 'error') {
        this.lastActiveFailureRetryAtByProvider[provider] = now
      }
    }

    const canRefreshIndividually = plan.providers.every((provider) =>
      INDIVIDUALLY_REFRESHABLE_PROVIDERS.has(provider)
    )
    if (!canRefreshIndividually) {
      await this.fetchAll()
      return
    }

    // Dedicated cycles retry failing providers without rereading healthy debounced siblings.
    if (plan.providers.includes('claude')) {
      await this.fetchClaudeOnly()
    }
    if (plan.providers.includes('codex')) {
      await this.fetchCodexOnly()
    }
    if (plan.providers.includes('grok')) {
      await this.fetchGrokOnly()
    }
    if (plan.providers.includes('kimi')) {
      await this.fetchKimiOnly()
    }
  }

  protected async refreshIfWatched(): Promise<void> {
    if (!this.shouldBackgroundPoll()) {
      return
    }
    const plan = this.getActiveWindowRefreshPlan(Date.now())
    await this.runActiveWindowRefreshPlan(plan)
  }
}
