import { randomUUID } from 'node:crypto'
import { getCommitMessageAgentSpec } from '../../shared/source-control/ai/generation/commit-message-agent-spec'
import { runGenerationRequest } from '../text-generation/agent-generation-request'
import { spawnSourceControlAgent } from '../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../text-generation/execution/source-control-generation-lanes'

type ModelFamily = 'anthropic' | 'openai' | 'google' | 'other'

type LocalReviewAgentId = 'claude' | 'codex' | 'opencode'

export type ReviewBackend = {
  kind: 'mio-agent'
  agentId: string
  heterogeneous: boolean
  call: (systemPrompt: string, userPrompt: string, signal?: AbortSignal) => Promise<string>
}

function inferModelFamily(identifier?: string): ModelFamily {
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

function orderedReviewAgents(
  authorAgent?: string,
  authorModel?: string
): { agentId: LocalReviewAgentId; heterogeneous: boolean }[] {
  const modelFamily = inferModelFamily(authorModel)
  const authorFamily = modelFamily !== 'other' ? modelFamily : inferModelFamily(authorAgent)
  const all: { agentId: LocalReviewAgentId; family: ModelFamily }[] = [
    { agentId: 'codex', family: 'openai' },
    { agentId: 'claude', family: 'anthropic' },
    { agentId: 'opencode', family: 'other' }
  ]
  return all
    .map(({ agentId, family }) => ({
      agentId,
      heterogeneous: authorFamily !== 'other' && family !== 'other' && family !== authorFamily
    }))
    .sort((left, right) => Number(right.heterogeneous) - Number(left.heterogeneous))
}

export function createAgentReviewBackend(input: {
  workdir: string
  authorAgent?: string
  authorModel?: string
  timeoutMs?: number
}): ReviewBackend {
  let candidates = orderedReviewAgents(input.authorAgent, input.authorModel)
  return {
    kind: 'mio-agent',
    get agentId() {
      return candidates[0].agentId
    },
    get heterogeneous() {
      return candidates[0].heterogeneous
    },
    async call(systemPrompt, userPrompt, parentSignal) {
      const deadline = AbortSignal.timeout(input.timeoutMs ?? 120_000)
      const signal = parentSignal ? AbortSignal.any([parentSignal, deadline]) : deadline
      const laneId = randomUUID()
      const cancel = () => cancelLocalGeneration('code-review', input.workdir, laneId)
      const combinedPrompt = `${systemPrompt}\n\n${userPrompt}`
      let lastError = 'No local review agent is available.'
      signal.addEventListener('abort', cancel, { once: true })
      try {
        for (const candidate of candidates) {
          signal.throwIfAborted()
          const { agentId } = candidate
          const spec = getCommitMessageAgentSpec(agentId)
          if (!spec) {
            continue
          }
          const result = await runGenerationRequest({
            params: { agentId, model: spec.defaultModelId, usesMioDefaultModel: true },
            prompt: combinedPrompt,
            target: { kind: 'local', cwd: input.workdir, laneId },
            operation: 'code-review',
            spawnAgent: spawnSourceControlAgent,
            shouldExecute: () => !signal.aborted
          })
          signal.throwIfAborted()
          if (result.success) {
            if (candidate !== candidates[0]) {
              candidates = [candidate, ...candidates.filter((other) => other !== candidate)]
            }
            return result.rawOutput
          }
          lastError = result.error
        }
        throw new Error(lastError)
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    }
  }
}
