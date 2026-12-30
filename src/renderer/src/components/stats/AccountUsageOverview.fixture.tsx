import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/mio-profiles/constants'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { AccountUsageOverview } from './AccountUsageOverview'

const now = Date.now()
const minute = 60_000
const names = ['lin', 'alex', 'kai', 'sam', 'jules']
const accounts = names.map((id) => ({
  id,
  email: `${id}@example.org`,
  managedHomePath: `/home/me/${id}`,
  createdAt: now,
  updatedAt: now,
  lastAuthenticatedAt: now
}))

function reading(id: string, session: number, week: number): ProviderRateLimits {
  return {
    provider: 'codex',
    planType: id === 'sam' ? 'pro' : 'plus',
    session: {
      windowMinutes: 300,
      usedPercent: session,
      resetsAt: now + (id === 'kai' ? -1 : 86) * minute,
      resetDescription: null
    },
    weekly: {
      windowMinutes: 10080,
      usedPercent: week,
      resetsAt: now + 3608 * minute,
      resetDescription: null
    },
    updatedAt: now - 5 * minute,
    status: id === 'jules' ? 'error' : 'ok',
    error: id === 'jules' ? 'Refresh failed' : null,
    usageMetadata: { readingAccount: { accountId: id, runtime: 'host', wslDistro: null } }
  }
}

const store = {
  settings: {
    ...getDefaultSettings('/home/me'),
    codexManagedAccounts: accounts,
    activeCodexManagedAccountId: 'lin',
    activeCodexManagedAccountIdsByRuntime: { host: 'lin', wsl: {} }
  },
  rateLimits: createEmptyRateLimitState({
    codex: reading('lin', 24, 58),
    inactiveCodexAccounts: [
      reading('alex', 12, 100),
      reading('kai', 95, 85),
      reading('sam', 57, 24),
      reading('jules', 83, 91)
    ].map((limits) => ({
      accountId: limits.usageMetadata!.readingAccount!.accountId,
      rateLimits: limits,
      updatedAt: now,
      isFetching: false
    })),
    claude: {
      ...reading('default', 51, 78),
      provider: 'claude',
      planType: 'max_5x',
      usageMetadata: undefined,
      extraUsage: {
        enabled: true,
        unit: 'currency',
        currencyCode: 'USD',
        balance: 34,
        spent: 16,
        spendLimit: 50,
        spentPercent: 32,
        disabledReason: null,
        resetsAt: null
      }
    },
    grok: {
      provider: 'grok',
      status: 'ok' as const,
      error: null,
      updatedAt: now - minute,
      session: null,
      weekly: null,
      extraUsage: {
        enabled: true,
        unit: 'credits',
        balance: 1280,
        unlimited: false,
        disabledReason: null,
        resetsAt: null
      }
    }
  }),
  fetchInactiveCodexAccountUsage: async () => {},
  fetchInactiveClaudeAccountUsage: async () => {},
  refreshRateLimits: async () => {}
}

export const overview = defineFixture({
  width: 700,
  store: { ...store, usagePercentageDisplay: 'remaining' },
  render: () => <AccountUsageOverview hostName={null} />,
  interact: async () => {
    await setRendererUiLanguage('zh')
  }
})

export const expanded = defineFixture({
  width: 640,
  store: { ...store, usagePercentageDisplay: 'used' },
  render: () => <AccountUsageOverview hostName={null} />,
  interact: async (frame) => {
    await setRendererUiLanguage('en')
    frame.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click()
  }
})

export const narrow = defineFixture({
  width: 318,
  store: { ...store, usagePercentageDisplay: 'remaining' },
  render: () => <AccountUsageOverview hostName={null} />,
  interact: async () => {
    await setRendererUiLanguage('zh')
  }
})

export const remote = defineFixture({
  width: 640,
  store: { ...store, statsHost: { kind: 'environment', environmentId: 'build' } },
  setup: () => {
    window.api.runtimeEnvironments.subscribe = async (_request, handlers) => {
      handlers.onResponse({
        id: 'fixture',
        ok: true,
        _meta: { runtimeId: 'build' },
        result: {
          type: 'snapshot',
          snapshot: {
            claude: { accounts: [], activeAccountId: null },
            codex: {
              accounts: [{ ...accounts[0], email: 'remote@example.org' }],
              activeAccountId: 'lin'
            },
            rateLimits: createEmptyRateLimitState({ codex: reading('lin', 80, 64) })
          }
        }
      })
      return { unsubscribe: () => {}, sendBinary: () => true }
    }
  },
  render: () => <AccountUsageOverview hostName="Build" />
})

const ubuntu = { runtime: 'wsl', wslDistro: 'Ubuntu' } as const
export const wsl = defineFixture({
  width: 640,
  store: {
    ...store,
    statsHost: { kind: 'environment', environmentId: 'ubuntu' },
    runtimeEnvironments: [
      {
        id: 'ubuntu',
        name: 'WSL Ubuntu',
        createdAt: 1,
        updatedAt: 1,
        lastUsedAt: null,
        runtimeId: 'fixture',
        preferredEndpointId: 'fixture',
        endpoints: [],
        miodDeployment: { kind: 'wsl', distro: 'Ubuntu', localPort: 1234, remotePort: 1234 }
      }
    ],
    settings: {
      ...store.settings,
      codexManagedAccounts: [
        ...accounts,
        {
          ...accounts[0],
          id: 'linux',
          email: 'ubuntu@example.org',
          managedHomeRuntime: 'wsl',
          wslDistro: 'Ubuntu'
        }
      ],
      activeCodexManagedAccountIdsByRuntime: { host: 'lin', wsl: { ubuntu: 'linux' } }
    },
    rateLimits: {
      ...store.rateLimits,
      codexTarget: ubuntu,
      claudeTarget: ubuntu,
      claude: null,
      codex: {
        ...reading('linux', 34, 80),
        usageMetadata: { readingAccount: { accountId: 'linux', ...ubuntu } }
      }
    }
  },
  render: () => <AccountUsageOverview hostName="WSL Ubuntu" />
})
