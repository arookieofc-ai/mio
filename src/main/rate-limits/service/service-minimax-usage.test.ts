import { okProvider, resetRateLimitProviderMocks } from './rate-limit-service-test-harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimitService } from './rate-limit-service'
import { fetchActiveClaudeRateLimits } from '../providers/claude/claude-active-usage-fetch'
import { fetchCodexRateLimits } from '../providers/codex/codex-fetcher'
import { fetchMiniMaxRateLimits } from '../providers/minimax/minimax-fetcher'

vi.mock('../providers/zcode/zcode-usage-fetcher', () => ({
  fetchZcodeRateLimits: vi.fn()
}))

vi.mock('../../minimax/minimax-api-key-store', () => ({
  hasMiniMaxApiKey: vi.fn(() => false)
}))

describe('RateLimitService', () => {
  beforeEach(() => {
    resetRateLimitProviderMocks()
    // Seed healthy siblings explicitly; clearAllMocks retains implementations from earlier cases.
    vi.mocked(fetchActiveClaudeRateLimits).mockResolvedValue(okProvider('claude', 7))
    vi.mocked(fetchCodexRateLimits).mockResolvedValue(okProvider('codex', 20))
  })

  it('clears the old quota when replacing a non-empty API key and the refresh fails', async () => {
    const service = new RateLimitService()
    let apiKey = 'sk-account-a'
    service.setMiniMaxConfigResolver(() => ({
      sessionCookie: '',
      groupId: '',
      models: 'general',
      endpoint: 'cn',
      apiKey
    }))
    vi.mocked(fetchMiniMaxRateLimits)
      .mockResolvedValueOnce(okProvider('minimax', 40, Date.now()))
      .mockRejectedValueOnce(new Error('MiniMax unavailable'))

    await service.refresh()
    expect(service.getState().minimax?.session?.usedPercent).toBe(40)

    apiKey = 'sk-account-b'
    await service.refresh()

    expect(service.getState().minimax?.status).toBe('error')
    expect(service.getState().minimax?.session).toBeNull()
    expect(fetchMiniMaxRateLimits).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiKey: 'sk-account-b' })
    )
  })
})
