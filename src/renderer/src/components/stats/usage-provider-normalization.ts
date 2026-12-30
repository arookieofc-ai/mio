import type {
  AgentUsageTokenTotals,
  UsageDailyModel
} from '../../../../shared/agent-usage/analytics/usage-analytics-types'
import { countActiveDays, getClaudeDailyTotal } from './usage-overview-daily-series'
import type {
  UsageOverviewInput,
  UsageProviderModelRow,
  UsageProviderOverview
} from './usage-overview-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function getNewInputTokens(summary: AgentUsageTokenTotals | null): number {
  if (!summary) {
    return 0
  }
  return Math.max(summary.inputTokens - summary.cachedInputTokens, 0)
}

// Why: aliased or blank model names still need a stable, readable row instead of an empty label.
function modelRowLabel(label: string, t: Translate): string {
  const trimmed = label.trim()
  return trimmed || t('auto.components.stats.usage.overview.model.unknownModel', 'Unknown model')
}

function dedupeModelRows(rows: UsageProviderModelRow[]): UsageProviderModelRow[] {
  // Why: two aliases can map to the same display label; summing them keeps the split honest.
  const byLabel = new Map<string, UsageProviderModelRow>()
  for (const row of rows) {
    const existing = byLabel.get(row.label)
    if (!existing) {
      byLabel.set(row.label, row)
      continue
    }
    const costKnown = existing.estimatedCostUsd !== null || row.estimatedCostUsd !== null
    byLabel.set(row.label, {
      ...existing,
      tokens: existing.tokens + row.tokens,
      estimatedCostUsd: costKnown
        ? (existing.estimatedCostUsd ?? 0) + (row.estimatedCostUsd ?? 0)
        : null,
      hasInferredPricing: existing.hasInferredPricing || row.hasInferredPricing
    })
  }
  return [...byLabel.values()]
}

export function summarizeUsageModels(dailyModels: UsageDailyModel[]): UsageProviderModelRow[] {
  return dedupeModelRows(
    dailyModels.map(({ model, tokens, estimatedCostUsd, hasInferredPricing }) => ({
      key: model ?? 'unknown',
      label: modelRowLabel(model ?? '', translate),
      tokens,
      estimatedCostUsd,
      hasInferredPricing
    }))
  ).sort((left, right) => right.tokens - left.tokens)
}

export function createClaudeProvider(
  input: UsageOverviewInput['claude'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  const dailyActiveDays = input.daily
    .filter((entry) => getClaudeDailyTotal(entry) > 0)
    .map((entry) => entry.day)
  return {
    id: 'claude',
    label: t('auto.components.stats.usage.overview.model.544d6d4c16', 'Claude'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyClaudeData ?? input.scanState?.hasAnyClaudeData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'turns',
    activityCount: summary?.turns ?? 0,
    totalTokens: summary
      ? summary.inputTokens +
        summary.outputTokens +
        summary.cacheReadTokens +
        summary.cacheWriteTokens
      : 0,
    newInputTokens: summary?.inputTokens ?? 0,
    outputTokens: summary?.outputTokens ?? 0,
    cacheTokens: summary ? summary.cacheReadTokens + summary.cacheWriteTokens : 0,
    reasoningTokens: 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: summary?.hasUnpricedModels ?? false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null,
    activeDays: countActiveDays(dailyActiveDays),
    models: dedupeModelRows(
      (input.modelBreakdown ?? []).map((row) => ({
        key: row.key,
        label: modelRowLabel(row.label, t),
        tokens: row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens,
        estimatedCostUsd: row.estimatedCostUsd
      }))
    )
  }
}

export function createCodexProvider(
  input: UsageOverviewInput['codex'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  const dailyActiveDays = input.daily
    .filter((entry) => entry.totalTokens > 0)
    .map((entry) => entry.day)
  return {
    id: 'codex',
    label: t('auto.components.stats.usage.overview.model.eb220d193b', 'Codex'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyCodexData ?? input.scanState?.hasAnyCodexData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: getNewInputTokens(summary),
    outputTokens: summary?.outputTokens ?? 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    reasoningTokens: summary?.reasoningOutputTokens ?? 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: summary?.hasUnpricedModels ?? false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null,
    activeDays: countActiveDays(dailyActiveDays),
    models: dedupeModelRows(
      (input.modelBreakdown ?? []).map((row) => ({
        key: row.key,
        label: modelRowLabel(row.label, t),
        tokens: row.totalTokens,
        estimatedCostUsd: row.estimatedCostUsd,
        hasInferredPricing: row.hasInferredPricing
      }))
    )
  }
}

export function createOpenCodeProvider(
  input: UsageOverviewInput['opencode'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  const dailyActiveDays = input.daily
    .filter((entry) => entry.totalTokens > 0)
    .map((entry) => entry.day)
  return {
    id: 'opencode',
    label: t('auto.components.stats.usage.overview.model.bc474051e5', 'OpenCode'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyOpenCodeData ?? input.scanState?.hasAnyOpenCodeData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: getNewInputTokens(summary),
    // OpenCode records reasoning separately from ordinary output.
    outputTokens: summary ? summary.outputTokens + summary.reasoningOutputTokens : 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    reasoningTokens: summary?.reasoningOutputTokens ?? 0,
    estimatedCostUsd: summary?.estimatedCostUsd ?? null,
    hasPartialCost: summary?.hasUnpricedModels ?? false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null,
    activeDays: countActiveDays(dailyActiveDays),
    models: dedupeModelRows(
      (input.modelBreakdown ?? []).map((row) => ({
        key: row.key,
        label: modelRowLabel(row.label, t),
        tokens: row.totalTokens,
        estimatedCostUsd: row.estimatedCostUsd
      }))
    )
  }
}

export function createMuseProvider(
  input: UsageOverviewInput['muse'],
  t: Translate = translate
): UsageProviderOverview {
  const summary = input.summary
  const dailyActiveDays = input.daily
    .filter((entry) => entry.totalTokens > 0)
    .map((entry) => entry.day)
  return {
    id: 'muse',
    label: t('auto.lib.agent.catalog.muse_label', 'Muse'),
    enabled: input.scanState?.enabled ?? false,
    isScanning: input.scanState?.isScanning ?? false,
    hasData: summary?.hasAnyMuseData ?? input.scanState?.hasAnyMuseData ?? false,
    lastScanCompletedAt: input.scanState?.lastScanCompletedAt ?? null,
    lastScanError: input.scanState?.lastScanError ?? null,
    sessions: summary?.sessions ?? 0,
    activityLabel: 'events',
    activityCount: summary?.events ?? 0,
    totalTokens: summary?.totalTokens ?? 0,
    newInputTokens: getNewInputTokens(summary),
    outputTokens: summary?.outputTokens ?? 0,
    cacheTokens: summary?.cachedInputTokens ?? 0,
    reasoningTokens: summary?.reasoningOutputTokens ?? 0,
    // Muse logs carry no price.
    estimatedCostUsd: null,
    hasPartialCost: false,
    topModel: summary?.topModel ?? null,
    topProject: summary?.topProject ?? null,
    activeDays: countActiveDays(dailyActiveDays),
    models: dedupeModelRows(
      (input.modelBreakdown ?? []).map((row) => ({
        key: row.key,
        label: modelRowLabel(row.label, t),
        tokens: row.totalTokens,
        estimatedCostUsd: null
      }))
    )
  }
}
