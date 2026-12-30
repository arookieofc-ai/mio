import type { UsageProviderId, UsageProviderOverview } from './usage-overview-types'
import {
  CATEGORY_ORDER,
  NODE_WIDTH,
  roundTokenFlowValue,
  safeTokenFlowValue,
  type UsageTokenFlowCategoryKey,
  type UsageTokenFlowMetric,
  type UsageTokenFlowNode
} from './usage-token-flow-types'

const MAX_MODEL_NODES_PER_PROVIDER = 5

export type TokenFlowBucket = {
  provider: UsageProviderOverview
  value: number
  categories: Map<UsageTokenFlowCategoryKey, number>
}

export type TokenFlowModelGroup = {
  providerId: UsageProviderId
  providerOrder: number
  models: UsageTokenFlowNode[]
  other: UsageTokenFlowNode | null
  unreported: UsageTokenFlowNode | null
}

export function providerTokenTotal(provider: UsageProviderOverview): number {
  const split =
    safeTokenFlowValue(provider.newInputTokens) +
    safeTokenFlowValue(provider.cacheTokens) +
    safeTokenFlowValue(provider.outputTokens)
  return Math.max(safeTokenFlowValue(provider.totalTokens), split)
}

export function buildTokenFlowBucket(
  provider: UsageProviderOverview,
  metric: UsageTokenFlowMetric
): TokenFlowBucket | null {
  const categories = new Map<UsageTokenFlowCategoryKey, number>()
  if (metric === 'cost') {
    const value = safeTokenFlowValue(provider.estimatedCostUsd)
    return value > 0 ? { provider, value, categories } : null
  }
  const newInput = safeTokenFlowValue(provider.newInputTokens)
  const cache = safeTokenFlowValue(provider.cacheTokens)
  const output = safeTokenFlowValue(provider.outputTokens)
  const value = providerTokenTotal(provider)
  if (value <= 0) {
    return null
  }
  categories.set('new-input', newInput)
  categories.set('cache', cache)
  const gap = value - (newInput + cache + output)
  const reasoning = safeTokenFlowValue(provider.reasoningTokens)
  const includedReasoning = gap <= 0.5 ? Math.min(output, reasoning) : 0
  categories.set('output', output - includedReasoning)
  if (includedReasoning > 0) {
    categories.set('reasoning', includedReasoning)
  }
  if (gap > 0.5) {
    // Why: name a gap "reasoning" only when the provider reports it; otherwise leave it unattributed.
    categories.set(Math.abs(gap - reasoning) <= 1 ? 'reasoning' : 'other', gap)
  }
  return { provider, value, categories }
}

export function buildTokenFlowModelGroup(
  bucket: TokenFlowBucket,
  providerOrder: number,
  metric: UsageTokenFlowMetric
): TokenFlowModelGroup {
  const providerId = bucket.provider.id
  let remaining = bucket.value
  const reported = bucket.provider.models
    .map((model) => ({
      key: model.key,
      label: model.label,
      value:
        metric === 'tokens'
          ? safeTokenFlowValue(model.tokens)
          : safeTokenFlowValue(model.estimatedCostUsd)
    }))
    .filter((model) => model.value > 0)
    .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
    .flatMap((model) => {
      const value = Math.min(model.value, remaining)
      remaining -= value
      if (value <= 0) {
        return []
      }
      return [
        {
          key: model.key,
          label: model.label,
          value,
          node: {
            id: `model:${providerId}:${model.key}`,
            kind: 'model' as const,
            column: 1 as const,
            label: model.label,
            value,
            share: 0,
            providerId,
            x: 0,
            y: 0,
            width: NODE_WIDTH,
            height: 0
          }
        }
      ]
    })
  const kept = reported.slice(0, MAX_MODEL_NODES_PER_PROVIDER)
  const omitted = reported.slice(MAX_MODEL_NODES_PER_PROVIDER)
  const omittedValue = omitted.reduce((sum, model) => sum + model.value, 0)
  // Why: per-model costs summed individually can leave float residue far below a cent; it is not a model.
  const unreportedValue = remaining > 0.005 ? remaining : 0
  const makeExtraNode = (
    kind: 'other-models' | 'unreported-models',
    value: number
  ): UsageTokenFlowNode => ({
    id: `${kind === 'other-models' ? 'other' : 'unreported'}:${providerId}`,
    kind,
    column: 1,
    label: '',
    value: roundTokenFlowValue(value),
    share: 0,
    providerId,
    count: kind === 'other-models' ? omitted.length : undefined,
    x: 0,
    y: 0,
    width: NODE_WIDTH,
    height: 0
  })
  return {
    providerId,
    providerOrder,
    models: kept.map((model) => model.node),
    other: omittedValue > 0 ? makeExtraNode('other-models', omittedValue) : null,
    unreported: unreportedValue > 0 ? makeExtraNode('unreported-models', unreportedValue) : null
  }
}

export function apportionTokenFlowCategories(
  modelValue: number,
  providerValue: number,
  categories: Map<UsageTokenFlowCategoryKey, number>
): Map<UsageTokenFlowCategoryKey, number> {
  const entries = CATEGORY_ORDER.flatMap((key) => {
    const value = categories.get(key) ?? 0
    return value > 0 ? [{ key, value }] : []
  })
  const result = new Map<UsageTokenFlowCategoryKey, number>()
  if (entries.length === 0 || providerValue <= 0 || modelValue <= 0) {
    return result
  }
  const exact = entries.map((entry) => (modelValue * entry.value) / providerValue)
  const base = exact.map((value) => Math.floor(value))
  let remainder = roundTokenFlowValue(modelValue - base.reduce((sum, value) => sum + value, 0))
  const order = exact
    .map((value, index) => ({ index, fraction: value - base[index] }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index)
  for (const item of order) {
    if (remainder <= 0) {
      break
    }
    base[item.index] += 1
    remainder -= 1
  }
  for (let index = 0; index < entries.length; index++) {
    if (base[index] > 0) {
      result.set(entries[index].key, base[index])
    }
  }
  return result
}
