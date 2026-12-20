import { useEffect, useRef, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type {
  KnowledgeGraphGenerationProgress,
  KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import type { ArchitectureWorkspace } from './architecture-snapshot'
import type { knowledgeGraphChanges } from './knowledge-graph-changes'

export type NodeLocation = { nodeId: string; offset: number; rootId?: string; expanded?: string[] }
export type SearchRequest = {
  text: string
  mode?: 'explore' | 'impact' | 'tour' | 'domain' | 'ask' | 'compare'
  guideIndex?: number
  limit?: number
  trail?: NodeLocation[]
  path?: string
}
type SearchResponse =
  | KnowledgeGraphResponse
  | { status: 'unsupported' | 'failed'; canGenerate: false; generation?: undefined }
export type CompletedSearch = {
  request: SearchRequest
  scope: ReturnType<typeof knowledgeGraphChanges> | undefined
  response: SearchResponse
}

function sameGeneration(
  previous: KnowledgeGraphGenerationProgress | undefined,
  next: KnowledgeGraphGenerationProgress | undefined
) {
  if (!previous || !next) {
    return previous === next
  }
  return (
    previous.runId === next.runId &&
    previous.agent === next.agent &&
    previous.full === next.full &&
    previous.phase === next.phase &&
    previous.phaseCount === next.phaseCount &&
    previous.batch === next.batch &&
    previous.batchCount === next.batchCount
  )
}

function reuseReadyGraph(previous: SearchResponse, next: SearchResponse): SearchResponse {
  if (
    previous.status !== 'ready' ||
    next.status !== 'ready' ||
    !previous.digest ||
    previous.digest !== next.digest
  ) {
    return next
  }
  if (
    previous.canGenerate === next.canGenerate &&
    previous.domain === next.domain &&
    sameGeneration(previous.generation, next.generation)
  ) {
    return previous
  }
  return {
    ...previous,
    canGenerate: next.canGenerate,
    domain: next.domain,
    generation: next.generation
  }
}

type Props = {
  request: SearchRequest
  scope: ReturnType<typeof knowledgeGraphChanges> | undefined
  target: ArchitectureWorkspace['target']
  worktree: string
  scanRoot: string
  pairingRevision?: number
  job?: Promise<unknown>
  revision: number
}

export function useKnowledgeGraphPolling({
  request,
  scope,
  target,
  worktree,
  scanRoot,
  pairingRevision,
  job,
  revision
}: Props) {
  const [completed, setCompleted] = useState<CompletedSearch>()
  const completedRef = useRef<CompletedSearch | undefined>(undefined)
  const location = request.trail?.at(-1)
  const mode = request.mode ?? 'explore'
  const domain = mode === 'domain'

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const query = request.text.trim()
    const method = location
      ? 'project.architecture.knowledgeGraphNode'
      : query
        ? 'project.architecture.knowledgeGraphSearch'
        : 'project.architecture.knowledgeGraphStatus'
    const params = {
      worktree,
      scanRoot,
      ...(domain ? { domain: true } : {}),
      ...(mode === 'tour' || domain ? { guideIndex: request.guideIndex ?? 0 } : {}),
      ...(location ? { nodeId: location.nodeId, offset: location.offset } : {}),
      ...(query && !location
        ? { query, limit: request.limit }
        : {
            canvas: { rootId: location?.rootId, expanded: location?.expanded, files: scope?.paths }
          })
    }
    const initialDelay = query && !location ? 220 : 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let initialPending = true
    let pollDelay = 1500
    const maxPollDelay = 10_000
    function schedule(delay: number, poll = true) {
      if (document.visibilityState !== 'visible') {
        return
      }
      clearTimeout(timer)
      timer = setTimeout(() => void read(poll), delay)
    }
    function onVisibilityChange() {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') {
        return
      }
      if (initialPending) {
        schedule(initialDelay, false)
      } else if (job || completedRef.current?.response.generation) {
        schedule(0)
      }
    }
    async function read(poll = false) {
      initialPending = false
      let response: SearchResponse
      try {
        response = await callRuntimeRpc<KnowledgeGraphResponse>(target, method, params, {
          timeoutMs: 60_000,
          expectedEnvironmentPairingRevision: pairingRevision,
          signal,
          background: poll
        })
        if (domain && !response.domain) {
          response = { status: 'unsupported', canGenerate: false }
        }
      } catch (error) {
        const unsupported =
          error instanceof RuntimeRpcCallError && error.code === 'method_not_found'
        response = { status: unsupported ? 'unsupported' : 'failed', canGenerate: false }
      }
      if (signal.aborted) {
        return
      }
      const previous = completedRef.current
      const sameRequest = previous?.request === request && previous.scope === scope
      const nextResponse = sameRequest ? reuseReadyGraph(previous.response, response) : response
      const next = { request, scope, response: nextResponse }
      if (!sameRequest || previous?.response !== nextResponse) {
        completedRef.current = next
        setCompleted(next)
      }
      if (job || response.generation) {
        const activityChanged =
          !sameRequest ||
          !previous ||
          previous.response.status !== response.status ||
          (previous?.response.status === 'ready' && response.status === 'ready'
            ? previous.response.digest !== response.digest
            : true) ||
          !sameGeneration(previous?.response.generation, response.generation)
        pollDelay = activityChanged ? 1500 : Math.min(pollDelay * 2, maxPollDelay)
        schedule(pollDelay)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    schedule(initialDelay, false)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      controller.abort()
    }
  }, [
    request,
    location,
    scope,
    target,
    worktree,
    pairingRevision,
    scanRoot,
    job,
    revision,
    mode,
    domain
  ])

  return completed
}
