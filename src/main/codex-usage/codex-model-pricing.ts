type CodexTokenRates = { input: number; cachedInput: number; output: number }
export type CodexModelPricing = CodexTokenRates & {
  /** Long-context rates apply to the entire request, including cached input and output. */
  longContext?: CodexTokenRates
}

export const LONG_CONTEXT_THRESHOLD_TOKENS = 272_000

type RateTuple = [input: number, cachedInput: number, output: number]

function tieredPricing(
  [input, cachedInput, output]: RateTuple,
  [longInput, longCachedInput, longOutput]: RateTuple
): CodexModelPricing {
  return {
    input,
    cachedInput,
    output,
    longContext: { input: longInput, cachedInput: longCachedInput, output: longOutput }
  }
}

export const MODEL_PRICING: Record<string, CodexModelPricing> = {
  'gpt-5': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1-codex': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1-codex-max': { input: 1.25, cachedInput: 0.125, output: 10 },
  'gpt-5.1-codex-mini': { input: 0.25, cachedInput: 0.025, output: 2 },
  'gpt-5.2': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.2-pro': { input: 21, cachedInput: 21, output: 168 },
  'gpt-5.2-codex': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.3': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.3-codex': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.3-codex-spark': { input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.4-mini': { input: 0.75, cachedInput: 0.075, output: 4.5 },
  'gpt-5.4-nano': { input: 0.2, cachedInput: 0.02, output: 1.25 },
  'gpt-5.4-pro': tieredPricing([30, 30, 180], [60, 60, 270]),
  'gpt-5.4': tieredPricing([2.5, 0.25, 15], [5, 0.5, 22.5]),
  'gpt-5.5-pro': tieredPricing([30, 30, 180], [60, 60, 270]),
  'gpt-5.5': tieredPricing([5, 0.5, 30], [10, 1, 45]),
  // Promotional Sol rates are listed through at least 2026-11-21.
  'gpt-5.6-sol': tieredPricing([4, 0.4, 20], [8, 0.8, 30]),
  'gpt-5.6-terra': tieredPricing([2, 0.2, 12], [4, 0.4, 18]),
  'gpt-5.6-luna': tieredPricing([0.2, 0.02, 1.2], [0.4, 0.04, 1.8]),
  'gpt-6-astra': tieredPricing([10, 1, 50], [20, 2, 75]),
  'gpt-6-sol': tieredPricing([2, 0.2, 10], [4, 0.4, 15]),
  'gpt-6.1-sol': tieredPricing([2, 0.1, 10], [4, 0.2, 15]),
  'gpt-6.2-astra': tieredPricing([8, 0.4, 40], [16, 0.8, 60]),
  'gpt-6.2-sol': tieredPricing([2, 0.1, 10], [4, 0.2, 15]),
  'gpt-6-luna': tieredPricing([0.1, 0.01, 0.5], [0.2, 0.02, 0.75])
}

const REASONING_TIER_SUFFIXES = ['minimal', 'low', 'medium', 'high', 'xhigh', 'auto', 'none']
const DATED_SNAPSHOT_SUFFIX = /-\d{4}-\d{2}-\d{2}$/
// Preserve model names ending in "-max"; only strip max/ultra inside parentheses.
const PARENTHESIZED_REASONING_TIERS = [...REASONING_TIER_SUFFIXES, 'max', 'ultra']

function stripParenthesizedReasoningTier(model: string): string | null {
  const match = model.match(/^(.*)\(([^()]*)\)$/)
  if (!match) {
    return model
  }
  const tier = match[2].trim().toLowerCase()
  if (!PARENTHESIZED_REASONING_TIERS.includes(tier)) {
    return null
  }
  return match[1].trimEnd()
}

function stripDashReasoningTiers(model: string): string {
  let current = model
  for (let index = 0; index < 4; index++) {
    const suffix = REASONING_TIER_SUFFIXES.find((tier) => current.endsWith(`-${tier}`))
    if (!suffix) {
      return current
    }
    current = current.slice(0, -suffix.length - 1)
  }
  return current
}

const MODEL_PRICING_PREFIXES = [
  'gpt-5.1-codex-max',
  'gpt-5.1-codex-mini',
  'gpt-5.1-codex',
  'gpt-5.1',
  'gpt-5.2-pro',
  'gpt-5.2-codex',
  'gpt-5.2',
  'gpt-5.3-codex-spark',
  'gpt-5.3-codex',
  'gpt-5.3',
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.4-pro',
  'gpt-5.4',
  'gpt-5.5-pro',
  'gpt-5.5',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-6-astra',
  'gpt-6-sol',
  'gpt-6.1-sol',
  'gpt-6-luna'
]

export function normalizeModelForPricing(model: string | null): string | null {
  if (!model) {
    return null
  }

  const lower = stripParenthesizedReasoningTier(model.toLowerCase().trim())
  if (!lower) {
    return null
  }

  const normalized = stripDashReasoningTiers(lower).replace(DATED_SNAPSHOT_SUFFIX, '')
  if (normalized === 'gpt-5' || normalized === 'gpt-5-codex') {
    return 'gpt-5'
  }
  if (normalized === 'gpt-6.2-astra' || normalized === 'gpt-6.2-sol') {
    return normalized
  }
  for (const prefix of MODEL_PRICING_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}-`)) {
      return prefix
    }
  }
  // Exact alias match avoids assigning Sol rates to future cheaper variants.
  if (normalized === 'gpt-5.6') {
    return 'gpt-5.6-sol'
  }
  return null
}
