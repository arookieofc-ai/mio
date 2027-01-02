import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ClaudeUsageCheckpoint } from './claude-usage-checkpoint'

it('keeps unexpired windows through a restart and an in-flight refresh only for the same Claude login', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mio-usage-'))
  const now = 1_800_000_000_000
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const account: ClaudeManagedAccount = {
    id: 'first',
    email: 'a@example.com',
    managedAuthPath: directory,
    authMethod: 'subscription-oauth',
    createdAt: now - 1000,
    updatedAt: now - 1000,
    lastAuthenticatedAt: now - 1000
  }
  const settings = {
    claudeOAuthUsageEnabled: true,
    claudeManagedAccounts: [account, { ...account, id: 'second', email: 'b@example.com' }],
    activeClaudeManagedAccountId: 'first'
  }
  const restart = () => new ClaudeUsageCheckpoint(directory, () => settings)
  const state = () => ({
    claude: null,
    inactiveClaudeAccounts: [],
    claudeTarget: { runtime: 'host' as const, wslDistro: null }
  })
  const reading: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    error: null,
    updatedAt: now,
    session: { usedPercent: 59, windowMinutes: 300, resetsAt: now - 1, resetDescription: null },
    weekly: {
      usedPercent: 100,
      windowMinutes: 10080,
      resetsAt: now + 3600000,
      resetDescription: null
    },
    usageMetadata: { readingAccount: { accountId: 'first', runtime: 'host', wslDistro: null } }
  }
  const restore = async () => {
    const restored: [string, boolean, ProviderRateLimits][] = []
    await restart().restore(state, (id, active, value) => restored.push([id, active, value]))
    return restored
  }
  try {
    const writer = restart()
    await writer.save({ ...state(), claude: reading })
    await writer.save(state())
    expect(await restore()).toMatchObject([
      [
        'first',
        true,
        { session: null, weekly: { usedPercent: 100 }, usageMetadata: { hydrated: true } }
      ]
    ])
    settings.activeClaudeManagedAccountId = 'second'
    expect(await restore()).toMatchObject([['first', false, { weekly: { usedPercent: 100 } }]])
    account.managedAuthRuntime = 'wsl'
    account.wslDistro = 'Ubuntu'
    expect(await restore()).toEqual([])
    account.managedAuthRuntime = 'host'
    account.lastAuthenticatedAt = now + 1
    expect(await restore()).toEqual([])
    settings.claudeOAuthUsageEnabled = false
    await writer.save(state())
    settings.claudeOAuthUsageEnabled = true
    account.lastAuthenticatedAt = now - 1000
    expect(await restore()).toEqual([])
  } finally {
    vi.useRealTimers()
    await rm(directory, { recursive: true, force: true })
  }
})
