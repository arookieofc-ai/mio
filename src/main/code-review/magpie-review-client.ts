import type { MagpieModelSummary } from '../../shared/magpie/magpie-types'
import { resolveMagpieGatewayTarget } from '../magpie/magpie-discovery'
import { fetchMagpieModels, probeMagpieGateway } from '../magpie/magpie-gateway-client'
import { runGenerationRequest } from '../text-generation/agent-generation-request'
import { spawnSourceControlAgent } from '../text-generation/execution/source-control-agent-launch'

export type ModelFamily = 'anthropic' | 'openai' | 'google' | 'other'

export type ReviewModelPick = {
  modelId: string
  family: ModelFamily
  heterogeneous: boolean
}

export type ReviewBackend =
  | {
      kind: 'mio-magpie'
      baseUrl: string
      modelId: string
      heterogeneous: boolean
      call: (systemPrompt: string, userPrompt: string, signal?: AbortSignal) => Promise<string>
    }
  | {
      kind: 'mio-agent'
      agentId: string
      heterogeneous: boolean
      call: (systemPrompt: string, userPrompt: string, signal?: AbortSignal) => Promise<string>
    }

const DEFAULT_COMPLETION_TIMEOUT_MS = 120_000

export function inferModelFamily(identifier?: string | null): ModelFamily {
  const value = identifier?.trim().toLowerCase() ?? ''
  if (!value) {
    return 'other'
  }
  if (/(?:claude|anthropic|sonnet|opus|haiku)/.test(value)) {
    return 'anthropic'
  }
  if (/(?:codex|openai|gpt-|o1|o3|o4)/.test(value)) {
    return 'openai'
  }
  if (/(?:gemini|google|antigravity)/.test(value)) {
    return 'google'
  }
  return 'other'
}

function modelQualityScore(model: MagpieModelSummary): number {
  const id = `${model.id} ${model.displayName}`.toLowerCase()
  let score = model.reasoning ? 20 : 10
  if (/(?:opus|pro|gpt-5|o3|sonnet-4|codex)/.test(id)) {
    score += 30
  } else if (/(?:sonnet|gpt-4|o4|flash|gemini-2\.5|gemini-3)/.test(id)) {
    score += 20
  }
  if (/(?:mini|nano|haiku|lite)/.test(id)) {
    score -= 10
  }
  return score
}

/** Pick the strongest available Magpie model, preferring a different model family than the author. */
export function selectHeterogeneousReviewModel(
  models: readonly MagpieModelSummary[],
  authorAgent?: string,
  authorModel?: string
): ReviewModelPick | null {
  if (models.length === 0) {
    return null
  }
  const authorFamily =
    inferModelFamily(authorModel) !== 'other'
      ? inferModelFamily(authorModel)
      : inferModelFamily(authorAgent)

  const ranked = models.map((model) => {
    const family = inferModelFamily(`${model.ownedBy ?? ''} ${model.id} ${model.displayName}`)
    const heterogeneous = authorFamily !== 'other' && family !== 'other' && family !== authorFamily
    return {
      modelId: model.id,
      family,
      heterogeneous,
      score: modelQualityScore(model) + (heterogeneous ? 100 : 0)
    }
  })

  ranked.sort(
    (left, right) => right.score - left.score || left.modelId.localeCompare(right.modelId)
  )
  const best = ranked[0]
  return best
    ? { modelId: best.modelId, family: best.family, heterogeneous: best.heterogeneous }
    : null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractCompletionContent(payload: unknown): string | null {
  if (!isPlainObject(payload)) {
    return null
  }
  const choices = payload.choices
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0]
    if (isPlainObject(first) && isPlainObject(first.message)) {
      const content = first.message.content
      if (typeof content === 'string' && content.trim()) {
        return content
      }
      if (Array.isArray(content)) {
        const text = content
          .filter((part): part is Record<string, unknown> => isPlainObject(part))
          .map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('')
          .trim()
        if (text) {
          return text
        }
      }
    }
  }
  return null
}

export async function callMagpieChatCompletion(input: {
  baseUrl: string
  modelId: string
  systemPrompt: string
  userPrompt: string
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<string> {
  const timeout = AbortSignal.timeout(input.timeoutMs ?? DEFAULT_COMPLETION_TIMEOUT_MS)
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
  const response = await fetch(`${input.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer magpie'
    },
    body: JSON.stringify({
      model: input.modelId,
      temperature: 0,
      stream: false,
      messages: [
        { role: 'system', content: input.systemPrompt },
        { role: 'user', content: input.userPrompt }
      ]
    }),
    signal
  })
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).trim()
    throw new Error(
      body
        ? `Magpie review request failed (HTTP ${response.status}): ${body.slice(0, 300)}`
        : `Magpie review request failed (HTTP ${response.status}).`
    )
  }
  const json: unknown = await response.json()
  const content = extractCompletionContent(json)
  if (!content) {
    throw new Error('Magpie returned an empty review completion.')
  }
  return content
}

export function orderedFallbackReviewAgents(
  authorAgent?: string
): { agentId: 'claude' | 'codex' | 'opencode'; heterogeneous: boolean }[] {
  const authorFamily = inferModelFamily(authorAgent)
  const all: { agentId: 'claude' | 'codex' | 'opencode'; family: ModelFamily }[] = [
    { agentId: 'codex', family: 'openai' },
    { agentId: 'claude', family: 'anthropic' },
    { agentId: 'opencode', family: 'other' }
  ]
  const prioritized = [...all].sort((left, right) => {
    const leftDiff = authorFamily !== 'other' && left.family !== authorFamily ? 1 : 0
    const rightDiff = authorFamily !== 'other' && right.family !== authorFamily ? 1 : 0
    return rightDiff - leftDiff
  })
  return prioritized.map((entry) => ({
    agentId: entry.agentId,
    heterogeneous: authorFamily !== 'other' && entry.family !== authorFamily
  }))
}

export async function resolveBuiltinReviewBackend(input: {
  workdir: string
  authorAgent?: string
  authorModel?: string
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<ReviewBackend | null> {
  // 1. Prefer local Magpie gateway for direct HTTP completion, automatic heterogeneous routing, and unified billing.
  try {
    const target = await resolveMagpieGatewayTarget({ cwd: input.workdir })
    const probe = await probeMagpieGateway(target.baseUrl, input.signal)
    if (probe.reachable) {
      const models = await fetchMagpieModels(target.baseUrl, input.signal)
      const pick = selectHeterogeneousReviewModel(models, input.authorAgent, input.authorModel)
      if (pick) {
        return {
          kind: 'mio-magpie',
          baseUrl: target.baseUrl,
          modelId: pick.modelId,
          heterogeneous: pick.heterogeneous,
          call: (systemPrompt, userPrompt, signal) =>
            callMagpieChatCompletion({
              baseUrl: target.baseUrl,
              modelId: pick.modelId,
              systemPrompt,
              userPrompt,
              timeoutMs: input.timeoutMs,
              signal
            })
        }
      }
    }
  } catch {
    // Fall through to read-only local agent execution when Magpie is unavailable.
  }

  // 2. Fallback to Mio's supervised read-only CLI agent runner so subscription-only users work zero-config.
  const candidates = orderedFallbackReviewAgents(input.authorAgent)
  return {
    kind: 'mio-agent',
    agentId: candidates[0].agentId,
    heterogeneous: candidates[0].heterogeneous,
    call: async (systemPrompt, userPrompt, signal) => {
      const combinedPrompt = `${systemPrompt}\n\n${userPrompt}`
      let lastError = 'No local review agent is available.'
      for (const candidate of candidates) {
        signal?.throwIfAborted()
        const result = await runGenerationRequest({
          params: {
            agentId: candidate.agentId,
            model: ''
          },
          prompt: combinedPrompt,
          target: { kind: 'local', cwd: input.workdir },
          operation: 'code-review',
          spawnAgent: spawnSourceControlAgent,
          shouldExecute: () => !signal?.aborted
        })
        if (result.success) {
          return result.rawOutput
        }
        lastError = result.error
      }
      throw new Error(lastError)
    }
  }
}
