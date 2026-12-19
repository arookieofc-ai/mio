import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSourceControlWatchConsumer } from '@/components/editor/external-changes/watching/source-control-watch-consumers'
import { MIO_WORKTREE_FILE_CHANGE_EVENT } from '@/runtime/files/watching/worktree-file-change-event'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useIntlLocale } from '@/i18n/use-translate'
import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import {
  KNOWLEDGE_GRAPH_PATH,
  DOMAIN_GRAPH_PATH,
  type KnowledgeGraphGenerationProgress,
  type KnowledgeGraphGenerationResult,
  type KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import { architectureScanRoot, type ArchitectureWorkspace } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { knowledgeGraphChanges } from './knowledge-graph-changes'

type NodeLocation = { nodeId: string; offset: number; rootId?: string; expanded?: string[] }
export type GraphMode = 'explore' | 'impact' | 'tour' | 'domain' | 'ask' | 'compare'
type SearchRequest = {
  text: string
  mode?: GraphMode
  guideIndex?: number
  limit?: number
  trail?: NodeLocation[]
  path?: string
}
type SearchResponse =
  | KnowledgeGraphResponse
  | { status: 'unsupported' | 'failed'; canGenerate: false; generation?: undefined }
type GenerationResult = KnowledgeGraphGenerationResult | 'cancel-failed'
const jobs = new Map<string, Promise<KnowledgeGraphGenerationResult>>()

function createGraphRefreshQueue(reload: () => void, refreshGit: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let graphChanged = false
  function flush() {
    timer = undefined
    const refresh = graphChanged ? reload : refreshGit
    graphChanged = false
    refresh()
  }
  return {
    schedule(includeGraph: boolean) {
      graphChanged ||= includeGraph
      timer ??= setTimeout(flush, graphChanged ? 300 : 800)
    },
    dispose() {
      clearTimeout(timer)
    }
  }
}

function useGraphWatch(
  workspace: ArchitectureWorkspace,
  reload: () => void,
  refreshGit: () => void
) {
  const { worktreeId, worktreePath, target } = workspace
  const scanRoot = architectureScanRoot(workspace)
  const runtimeEnvironmentId = target.kind === 'environment' ? target.environmentId : null
  useSourceControlWatchConsumer(`architecture:${workspace.key}`, {
    worktreeId,
    worktreePath,
    runtimeEnvironmentId,
    connectionId: undefined
  })
  useEffect(() => {
    const root = normalizeRuntimePathForComparison(worktreePath)
    const graph = normalizeRuntimePathForComparison(
      resolveRuntimePath(scanRoot, KNOWLEDGE_GRAPH_PATH)
    )
    const directory = normalizeRuntimePathForComparison(resolveRuntimePath(scanRoot, '.ua'))
    const domain = normalizeRuntimePathForComparison(
      resolveRuntimePath(scanRoot, DOMAIN_GRAPH_PATH)
    )
    function matches(path?: string) {
      if (!path) {
        return false
      }
      const candidate = normalizeRuntimePathForComparison(path)
      return candidate === graph || candidate === domain || candidate === directory
    }
    const queue = createGraphRefreshQueue(reload, refreshGit)
    function onChange({ detail }: WindowEventMap[typeof MIO_WORKTREE_FILE_CHANGE_EVENT]) {
      const { payload } = detail
      if (
        detail.runtimeEnvironmentId !== runtimeEnvironmentId ||
        payload.connectionId ||
        normalizeRuntimePathForComparison(payload.worktreePath) !== root
      ) {
        return
      }
      const graphChanged =
        payload.resync ||
        payload.events.some(
          (event) =>
            event.kind === 'overflow' ||
            matches(event.absolutePath) ||
            matches(event.oldAbsolutePath)
        )
      const checkGit =
        !workspace.isFolder &&
        payload.events.some(
          (event) =>
            !normalizeRuntimePathForComparison(event.absolutePath).startsWith(`${directory}/`)
        )
      if (graphChanged || checkGit) {
        queue.schedule(graphChanged)
      }
    }
    window.addEventListener(MIO_WORKTREE_FILE_CHANGE_EVENT, onChange)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener(MIO_WORKTREE_FILE_CHANGE_EVENT, onChange)
      window.removeEventListener('focus', reload)
      queue.dispose()
    }
  }, [worktreePath, scanRoot, runtimeEnvironmentId, workspace.isFolder, reload, refreshGit])
}

export function useKnowledgeGraph(workspace: ArchitectureWorkspace, changes: ArchitectureChanges) {
  const { target, worktreeId, pairingRevision, key } = workspace
  const { refresh: refreshGit, data } = changes
  const language = useIntlLocale().startsWith('zh') ? 'zh' : 'en'
  const scanRoot = architectureScanRoot(workspace)
  const worktree = toRuntimeWorktreeSelector(worktreeId)
  const [request, setRequest] = useState<SearchRequest>({ text: '' })
  const location = request.trail?.at(-1)
  const mode = request.mode ?? 'explore'
  const domain = mode === 'domain'
  const impact = mode === 'impact' && !location?.rootId
  const scope = useMemo(
    () => (impact ? knowledgeGraphChanges(scanRoot, data, request.path) : undefined),
    [impact, scanRoot, data, request.path]
  )
  const [completed, setCompleted] = useState<{
    request: SearchRequest
    scope: typeof scope
    response: SearchResponse
  }>()
  const [revision, setRevision] = useState(0)
  const [job, setJob] = useState(() => jobs.get(key))
  const [result, setResult] = useState<GenerationResult>()
  const [canceling, setCanceling] = useState(false)
  const reload = useCallback(() => {
    setRevision((value) => value + 1)
    refreshGit()
  }, [refreshGit])
  useGraphWatch(workspace, reload, refreshGit)
  const call = useCallback(
    <T>(
      method: string,
      params: Record<string, unknown>,
      signal?: AbortSignal,
      timeoutMs = 60_000
    ) =>
      callRuntimeRpc<T>(
        target,
        method,
        { worktree, scanRoot, ...params },
        {
          timeoutMs,
          signal,
          expectedEnvironmentPairingRevision: pairingRevision
        }
      ),
    [target, worktree, scanRoot, pairingRevision]
  )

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
    let timer: ReturnType<typeof setTimeout>
    async function read(poll = false) {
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
      setCompleted({ request, scope, response })
      if (job || response.generation) {
        timer = setTimeout(() => void read(true), 1500)
      }
    }
    timer = setTimeout(() => void read(), query && !location ? 220 : 0)
    return () => {
      clearTimeout(timer)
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

  useEffect(() => {
    if (!job) {
      return
    }
    let live = true
    void job.then((outcome) => {
      if (live) {
        setJob(undefined)
        setResult(outcome)
        reload()
      }
    })
    return () => {
      live = false
    }
  }, [job, reload])

  function generate(agent: KnowledgeGraphGenerationProgress['agent'], full: boolean) {
    if (jobs.has(key) || completed?.response.generation) {
      return
    }
    const pending = call<KnowledgeGraphGenerationResult>(
      'project.architecture.knowledgeGraphGenerate',
      { agent, language, full, domain },
      undefined,
      31 * 60_000
    )
      .catch(() => 'failed' as const)
      .finally(() => jobs.delete(key))
    jobs.set(key, pending)
    setResult(undefined)
    setJob(pending)
  }

  async function cancel(runId: string) {
    setCanceling(true)
    try {
      await call('project.architecture.knowledgeGraphCancel', { runId }, undefined, 10_000)
    } catch {
      setResult('cancel-failed')
    }
    setCanceling(false)
    reload()
  }

  return {
    request,
    mode,
    call,
    language,
    revision,
    setRequest,
    response: (completed?.request.mode === 'domain') === domain ? completed?.response : undefined,
    scope,
    pending: completed?.request !== request || completed.scope !== scope,
    sameCanvas:
      completed?.scope === scope &&
      completed?.request.mode === request.mode &&
      completed?.request.guideIndex === request.guideIndex &&
      completed?.request.trail?.at(-1)?.rootId === location?.rootId,
    reload,
    generate,
    cancel,
    canceling,
    result,
    running: !!job || !!completed?.response.generation
  }
}
