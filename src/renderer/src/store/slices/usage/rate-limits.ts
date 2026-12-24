import type { StateCreator } from 'zustand'
import type {
  RateLimitRuntimeTarget,
  RateLimitState,
  RuntimeTargetUsageProvider
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { AppState } from '../../types'

export type RateLimitSlice = {
  rateLimits: RateLimitState
  fetchRateLimits: () => Promise<void>
  refreshRateLimits: (onFailure?: () => void) => Promise<void>
  refreshGrokRateLimits: () => Promise<void>
  refreshClaudeRateLimitsForTarget: (target: RateLimitRuntimeTarget) => Promise<void>
  refreshCodexRateLimitsForTarget: (target: RateLimitRuntimeTarget) => Promise<void>
  consumeCodexRateLimitResetCredit: () => Promise<void>
  fetchInactiveClaudeAccountUsage: (onFailure?: () => void) => Promise<void>
  fetchInactiveCodexAccountUsage: (onFailure?: () => void) => Promise<void>
  setRateLimitsFromPush: (state: RateLimitState) => void
}

export const createRateLimitSlice: StateCreator<AppState, [], [], RateLimitSlice> = (set, get) => {
  const refreshProviderForTarget = async (
    provider: RuntimeTargetUsageProvider,
    target: RateLimitRuntimeTarget
  ): Promise<void> => {
    const current = get().rateLimits
    const targetKey = provider === 'claude' ? 'claudeTarget' : 'codexTarget'
    const currentTarget = current[targetKey]
    const targetChanged =
      currentTarget.runtime !== target.runtime || currentTarget.wslDistro !== target.wslDistro
    const usage = current[provider]
    set({
      rateLimits: {
        ...current,
        [targetKey]: target,
        [provider]:
          usage && !targetChanged
            ? { ...usage, status: 'fetching' }
            : {
                provider,
                session: null,
                weekly: null,
                updatedAt: 0,
                error: null,
                status: 'fetching'
              }
      }
    })
    try {
      const state = await (provider === 'claude'
        ? window.api.rateLimits.refreshClaudeForTarget(target)
        : window.api.rateLimits.refreshCodexForTarget(target))
      set({ rateLimits: state })
    } catch (error) {
      const label = provider === 'claude' ? 'Claude' : 'Codex'
      console.error(`Failed to refresh ${label} usage for runtime:`, error)
    }
  }

  return {
    rateLimits: createEmptyRateLimitState(),

    fetchRateLimits: async () => {
      try {
        const state = await window.api.rateLimits.get()
        set({ rateLimits: state })
      } catch (error) {
        console.error('Failed to fetch rate limits:', error)
      }
    },

    refreshRateLimits: async (onFailure) => {
      try {
        const state = await window.api.rateLimits.refresh()
        set({ rateLimits: state })
      } catch (error) {
        console.error('Failed to refresh rate limits:', error)
        onFailure?.()
      }
    },

    refreshGrokRateLimits: async () => {
      try {
        const state = await window.api.rateLimits.refreshGrok()
        set({ rateLimits: state })
      } catch (error) {
        console.error('Failed to refresh Grok usage:', error)
      }
    },

    refreshClaudeRateLimitsForTarget: (target) => refreshProviderForTarget('claude', target),

    refreshCodexRateLimitsForTarget: (target) => refreshProviderForTarget('codex', target),

    consumeCodexRateLimitResetCredit: async () => {
      try {
        const result = await window.api.rateLimits.consumeCodexResetCredit()
        set({ rateLimits: result.state })
      } catch (error) {
        console.error('Failed to consume Codex rate-limit reset:', error)
        throw error
      }
    },

    fetchInactiveClaudeAccountUsage: async (onFailure) => {
      try {
        await window.api.rateLimits.fetchInactiveClaudeAccounts()
      } catch (error) {
        console.error('Failed to fetch inactive Claude account usage:', error)
        onFailure?.()
      }
    },

    fetchInactiveCodexAccountUsage: async (onFailure) => {
      try {
        await window.api.rateLimits.fetchInactiveCodexAccounts()
      } catch (error) {
        console.error('Failed to fetch inactive Codex account usage:', error)
        onFailure?.()
      }
    },

    setRateLimitsFromPush: (state) => {
      set({ rateLimits: state })
    }
  }
}
