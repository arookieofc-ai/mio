import type { CodexUsageSnapshot } from '../session-scanner-types'
import { asRecord } from './session-record-fields'

export {
  addCodexUsageTokenTotals as addCodexUsage,
  subtractCodexUsageTokenTotals as subtractCodexUsage
} from '../../../shared/agent-usage/analytics/codex-usage-token-math'

export function tokenTotal(value: unknown): number {
  const usage = asRecord(value)
  if (!usage) {
    return 0
  }
  const explicitTotal =
    numberValue(usage.total) || numberValue(usage.totalTokens) || numberValue(usage.total_tokens)
  if (explicitTotal > 0) {
    return explicitTotal
  }

  // OpenCode nests its cache buckets as tokens.cache.{read,write}.
  const nestedCache = asRecord(usage.cache)
  const fields: unknown[] = [
    nestedCache?.read,
    nestedCache?.write,
    usage.input,
    usage.inputTokens,
    usage.input_tokens,
    usage.output,
    usage.outputTokens,
    usage.output_tokens,
    usage.cacheRead,
    usage.cacheReadTokens,
    usage.cache_read_input_tokens,
    usage.cacheWrite,
    usage.cacheWriteTokens,
    usage.cache_creation_input_tokens,
    usage.cached,
    usage.cachedInputTokens,
    usage.cached_input_tokens,
    usage.reasoning,
    usage.reasoningOutputTokens,
    usage.reasoning_output_tokens
  ]
  return fields.reduce<number>((total, current) => total + numberValue(current), 0)
}

export function copilotModelMetricsTotal(metrics: Record<string, unknown>): number {
  let total = 0
  for (const metric of Object.values(metrics)) {
    const usage = asRecord(asRecord(metric)?.usage)
    // inputTokens already includes cache reads and writes; outputTokens includes reasoning.
    total += numberValue(usage?.inputTokens) + numberValue(usage?.outputTokens)
  }
  return total
}

export function normalizeCodexUsage(value: unknown): CodexUsageSnapshot | null {
  const usage = asRecord(value)
  if (!usage) {
    return null
  }
  const inputTokens = numberValue(usage.input_tokens)
  const cachedInputTokens = numberValue(usage.cached_input_tokens ?? usage.cache_read_input_tokens)
  const outputTokens = numberValue(usage.output_tokens)
  const reasoningOutputTokens = numberValue(usage.reasoning_output_tokens)
  const totalTokens = numberValue(usage.total_tokens)

  return {
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningOutputTokens,
    totalTokens: totalTokens > 0 ? totalTokens : inputTokens + outputTokens
  }
}

export function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
