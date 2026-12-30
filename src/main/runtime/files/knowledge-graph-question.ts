import { generateWorkspaceText } from './generate-workspace-text'
import type { z } from 'zod'
import {
  graphQuestionContext,
  parseGraphAnswer,
  type GraphAnswer
} from '../../../shared/architecture/knowledge-graph-question'
import type { KnowledgeGraphAsk } from '../../../shared/rpc-contract/projects/project-runtime-params'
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
    if (target.ssh) {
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
    const output = await generateWorkspaceText(host, {
      agent,
      cwd: target.directory,
      distro: target.wslDistro,
      operation: 'architecture',
      runId,
      prompt,
      signal
    })
    return parseGraphAnswer(output, references)
  } finally {
    questions.delete(runId)
  }
}
