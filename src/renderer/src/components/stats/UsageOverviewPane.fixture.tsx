import { defineFixture } from '../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { UsageOverviewPane } from './UsageOverviewPane'
import { formatLocalDay } from './usage-overview-daily-series'

const now = new Date()
const daily = [24, 16, 23, 30, 18, 40, 34, 29, 48, 32].map((n, index, all) => {
  const day = new Date(now)
  day.setDate(day.getDate() - all.length + index + 1)
  const model = index % 3 === 0 ? 'gpt-5.4' : 'gpt-5'
  const estimatedCostUsd = n * (model === 'gpt-5' ? 0.02325 : 0.0365)
  return {
    day: formatLocalDay(day),
    sessions: index % 3 === 0 ? 2 : 3,
    models: [{ model, tokens: n * 10_000, estimatedCostUsd }],
    activityCount: n,
    inputTokens: n * 8_000,
    cachedInputTokens: n * 6_000,
    outputTokens: n * 2_000,
    reasoningOutputTokens: n * 750,
    totalTokens: n * 10_000,
    estimatedCostUsd,
    hasUnpricedModels: false
  }
})
const count = daily.reduce((total, point) => total + point.activityCount, 0)
const modelBreakdown = ['gpt-5', 'gpt-5.4'].map((model) => {
  const rows = daily.filter((point) => point.models[0].model === model)
  const events = rows.reduce((total, point) => total + point.activityCount, 0)
  return {
    key: model,
    label: model,
    events,
    sessions: rows.reduce((total, point) => total + point.sessions, 0),
    totalTokens: events * 10_000,
    inputTokens: events * 8_000,
    cachedInputTokens: events * 6_000,
    outputTokens: events * 2_000,
    reasoningOutputTokens: events * 750,
    hasInferredPricing: false,
    estimatedCostUsd: rows.reduce((sum, point) => sum + point.estimatedCostUsd, 0)
  }
})
const scan = {
  enabled: false,
  isScanning: false,
  lastScanError: null,
  lastScanStartedAt: null,
  lastScanCompletedAt: null
}
const store = {
  observeClaudeUsage: () => () => {},
  observeCodexUsage: () => () => {},
  observeOpenCodeUsage: () => () => {},
  observeMuseUsage: () => () => {},
  claudeUsageScanState: { ...scan, hasAnyClaudeData: false },
  openCodeUsageScanState: { ...scan, hasAnyOpenCodeData: false },
  museUsageScanState: { ...scan, hasAnyMuseData: false },
  codexUsageScanState: {
    ...scan,
    enabled: true,
    hasAnyCodexData: true,
    lastScanCompletedAt: now.getTime()
  },
  codexUsageDaily: daily,
  codexUsageModelBreakdown: modelBreakdown,
  codexUsageSummary: {
    scope: 'mio' as const,
    range: 'all' as const,
    sessions: 26,
    events: count,
    inputTokens: count * 8_000,
    cachedInputTokens: count * 6_000,
    outputTokens: count * 2_000,
    reasoningOutputTokens: count * 750,
    totalTokens: count * 10_000,
    topModel: 'gpt-5',
    topProject: 'studio',
    estimatedCostUsd: daily.reduce((sum, point) => sum + point.estimatedCostUsd, 0),
    hasAnyCodexData: true,
    hasUnpricedModels: false
  }
}

export const history = defineFixture({
  width: 700,
  store,
  render: () => <UsageOverviewPane />,
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    frame.querySelector<HTMLButtonElement>('[data-overlay-key="cost"]')?.click()
  }
})

export const today = defineFixture({
  width: 700,
  store,
  render: () => <UsageOverviewPane />,
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    frame
      .querySelector('[data-usage-date-range-trigger]')
      ?.parentElement?.querySelector<HTMLButtonElement>('[role="tab"]')
      ?.click()
  }
})

export const narrow = defineFixture({
  width: 350,
  store,
  render: () => <UsageOverviewPane />,
  interact: async (frame) => {
    await setRendererUiLanguage('en')
    frame
      .querySelector('[data-usage-date-range-trigger]')
      ?.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]
      ?.click()
  }
})
export const olderHost = defineFixture({
  width: 620,
  store: {
    ...store,
    codexUsageDaily: daily.map(
      ({
        day,
        inputTokens,
        cachedInputTokens,
        outputTokens,
        reasoningOutputTokens,
        totalTokens
      }) => ({
        day,
        inputTokens,
        cachedInputTokens,
        outputTokens,
        reasoningOutputTokens,
        totalTokens
      })
    )
  },
  render: () => <UsageOverviewPane />,
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    frame
      .querySelector('[data-usage-date-range-trigger]')
      ?.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]
      ?.click()
  }
})
