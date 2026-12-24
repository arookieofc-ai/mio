import { expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { buildAccountUsageGroups } from './account-usage-rows'

it('keeps an outgoing reading on its verified login across a roster switch and rejects a different WSL distro', () => {
  const outgoing: ProviderRateLimits = {
    provider: 'codex',
    session: { usedPercent: 83, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    status: 'ok',
    error: null,
    updatedAt: 10,
    usageMetadata: { readingAccount: { accountId: 'old', runtime: 'host', wslDistro: null } }
  }
  const wrongDistro: ProviderRateLimits = {
    ...outgoing,
    usageMetadata: { readingAccount: { accountId: 'linux', runtime: 'wsl', wslDistro: 'Debian' } }
  }
  const rateLimits = createEmptyRateLimitState({
    codex: outgoing,
    inactiveCodexAccounts: [
      { accountId: 'new', rateLimits: outgoing, updatedAt: 10, isFetching: false },
      { accountId: 'linux', rateLimits: wrongDistro, updatedAt: 10, isFetching: false }
    ]
  })
  const account = (id: string) => ({
    id,
    email: `${id}@example.org`,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  })
  const groups = buildAccountUsageGroups(
    rateLimits,
    null,
    {
      rateLimits,
      claude: { accounts: [], activeAccountId: null },
      codex: {
        accounts: [
          account('old'),
          account('new'),
          { ...account('linux'), managedHomeRuntime: 'wsl', wslDistro: 'Ubuntu' }
        ],
        activeAccountId: 'new'
      }
    },
    translate
  )
  expect(
    groups.flatMap(({ rows }) =>
      rows.map(({ id, limits }) => [id, limits?.session?.usedPercent ?? null])
    )
  ).toEqual([
    ['new', null],
    ['old', 83],
    ['linux', null]
  ])
})
