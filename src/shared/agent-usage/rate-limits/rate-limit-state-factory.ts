import type { ProviderRateLimits, RateLimitState } from './rate-limit-types'

export function apiAccountUsage(provider: 'claude' | 'codex'): ProviderRateLimits {
  return {
    provider,
    session: null,
    weekly: null,
    updatedAt: 0,
    error: null,
    status: 'unavailable',
    usageMetadata: {
      credentialSource: 'api-key',
      failureKind: 'usage-unavailable',
      attemptedSources: []
    }
  }
}

// Why: single source of the empty shape so a new provider field never forces edits at unrelated call sites.
export function createEmptyRateLimitState(overrides: Partial<RateLimitState> = {}): RateLimitState {
  return {
    claude: null,
    codex: null,
    opencodeGo: null,
    kimi: null,
    minimax: null,
    grok: null,
    antigravity: null,
    cursor: null,
    zcode: null,
    muse: null,
    minimaxCookieConfigured: false,
    minimaxApiKeyConfigured: false,
    opencodeGoApiKeyConfigured: false,
    grokAuthConfigured: false,
    cursorAuthConfigured: false,
    zcodePlanApiKeyConfigured: false,
    claudeTarget: { runtime: 'host', wslDistro: null },
    codexTarget: { runtime: 'host', wslDistro: null },
    inactiveClaudeAccounts: [],
    inactiveCodexAccounts: [],
    ...overrides
  }
}
