import type { z } from 'zod'
import { isTuiAgentEnabled } from '../../../shared/agent-launch/catalog/tui-agent-selection'
import {
  graphQuestionContext,
  parseGraphAnswer,
  type GraphAnswer
} from '../../../shared/architecture/knowledge-graph-question'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { wslDistroForCommand } from '../../../shared/file-access/wsl-paths'
import type { KnowledgeGraphAsk } from '../../../shared/rpc-contract/projects/project-runtime-params'
import { mergeCommandEnvironment } from '../../../shared/shell/launch/command-environment'
import { getCommitMessageAgentSpec } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { runGenerationRequest } from '../../text-generation/agent-generation-request'
import { prepareTextGenerationAccountEnv } from '../../text-generation/execution/commit-message-agent-environment'
import { spawnSourceControlAgent } from '../../text-generation/execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../../text-generation/execution/source-control-generation-lanes'
import { structuredAgentSettingsEnv } from '../agent-session/environment/structured-agent-launch-env'
import { currentGraphVersion } from './architecture-knowledge-graph'
import type { GenerationHost } from './understand-anything-generation'

type Question = z.infer<typeof KnowledgeGraphAsk>
const questions = new Map<
  string,
  { worktree: string; scanRoot?: string; controller: AbortController }
>()

export function cancelGraphQuestion(params: Pick<Question, 'worktree' | 'scanRoot' | 'runId'>) {
  const job = questions.get(params.runId)
  if (!job || job.worktree !== params.worktree || job.scanRoot !== params.scanRoot) {
    return false
  }
  job.controller.abort()
  return true
}

export async function askKnowledgeGraph(
  host: GenerationHost,
  params: Question,
  requestSignal?: AbortSignal
): Promise<GraphAnswer> {
  const { runId, worktree, scanRoot, agent } = params
  if (questions.has(runId)) {
    throw new Error('Duplicate question')
  }
  const controller = new AbortController()
  questions.set(runId, { worktree, scanRoot, controller })
  const signal = requestSignal
    ? AbortSignal.any([requestSignal, controller.signal])
    : controller.signal
  try {
    const { graph, target } = await currentGraphVersion(host, params, signal)
    const settings = host.requireStore().getSettings()
    const spec = getCommitMessageAgentSpec(agent)
    if (target.ssh || !spec || !isTuiAgentEnabled(agent, settings.disabledTuiAgents)) {
      throw new Error('Analysis agent unavailable')
    }
    const { prompt, references } = graphQuestionContext(
      graph,
      params.question,
      params.language,
      params.nodeId
    )
    if (!references.length) {
      return { answer: '', sources: [] }
    }
    const cwd = target.directory
    const wslDistro = target.wslDistro ?? wslDistroForCommand(cwd) ?? undefined
    const account = await waitForPromiseWithSignal(
      prepareTextGenerationAccountEnv(
        agent,
        host.getCommitMessageAgentEnvironmentResolvers(),
        wslDistro ? { runtime: 'wsl', wslDistro } : { runtime: 'host' }
      ),
      signal
    )
    if (!account.ok) {
      throw new Error('Analysis agent account unavailable')
    }
    const env = wslDistro
      ? account.env
      : mergeCommandEnvironment(
          account.env,
          structuredAgentSettingsEnv(agent, settings),
          process.platform
        )
    const cancel = () => cancelLocalGeneration('architecture', cwd, runId)
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const result = await runGenerationRequest({
        params: {
          agentId: agent,
          model: spec.defaultModelId,
          usesMioDefaultModel: true,
          agentCommandOverride: settings.agentCmdOverrides?.[agent]
        },
        prompt,
        toolFree: true,
        target: { kind: 'local', cwd, laneId: runId, env, wslDistro },
        operation: 'architecture',
        spawnAgent: spawnSourceControlAgent,
        shouldExecute: () => !signal.aborted
      })
      signal.throwIfAborted()
      if (!result.success) {
        throw new Error('Graph question failed')
      }
      return parseGraphAnswer(result.rawOutput, references)
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  } finally {
    questions.delete(runId)
  }
}
