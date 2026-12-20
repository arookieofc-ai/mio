import { stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import {
  knowledgeGraphCanvas,
  type CanvasQuery
} from '../../../shared/architecture/knowledge-graph-canvas'
import {
  DOMAIN_GRAPH_PATH,
  KNOWLEDGE_GRAPH_PATH,
  knowledgeGraphDetail,
  searchKnowledgeGraph,
  type KnowledgeGraphResponse
} from '../../../shared/architecture/understand-anything-graph'
import { graphDomains, graphTour } from '../../../shared/architecture/knowledge-graph-guide'
import { isArchitecturePath } from '../../../shared/architecture/project-graph'
import { relativePathInsideRoot } from '../../../shared/file-access/cross-platform-path'
import {
  NodeFileReadTooLargeError,
  readNodeFileHandleWithinLimit
} from '../../../shared/file-content/node-bounded-file-reader'
import {
  isDescendantOrEqualAsync,
  isPathAbsentError,
  normalizeExistingPath
} from '../../filesystem/local-file-io/filesystem-path-containment'
import { openLocalRegularFile } from '../../filesystem/local-file-io/local-regular-file-read'
import { readDirectFile } from '../../ssh/direct/direct-ssh-files'
import { resolveRuntimeAuthorizedPath } from './chat-scratch-file-root'
import type { RuntimeFileCommandHost } from './file-command-host'
import {
  requireLocalRuntimeFileRoute,
  runtimeFileSshTargetId,
  type ResolvedRuntimeFileTarget
} from './file-target'
import { joinWorktreeRelativePath } from './paths/runtime-relative-paths'
import { getUnderstandAnythingGenerationProgress } from './understand-anything-progress'
import {
  cacheGraph,
  cachedGraph,
  graphFile,
  type GraphFile
} from './architecture-knowledge-graph-cache'
export const GRAPH_BYTE_LIMIT = 32 * 1024 * 1024
export type GraphHost = Pick<RuntimeFileCommandHost, 'resolveRuntimeFileTarget' | 'requireStore'>
export type GraphGenerationTarget = Pick<
  ResolvedRuntimeFileTarget,
  'wslDistro' | 'localGitOptions'
> & { directory: string }
type GraphRequest = { worktree: string } & Partial<{
  scanRoot: string
  query: string
  limit: number
  nodeId: string
  offset: number
  canvas: CanvasQuery
  domain: boolean
  guideIndex: number
  save: boolean
}>
function graphRoot(root: string, scanRoot = root) {
  const subpath = relativePathInsideRoot(root, scanRoot)
  if (subpath === null || (subpath && !isArchitecturePath(subpath))) {
    throw new Error('Invalid architecture scan root')
  }
  return subpath ? joinWorktreeRelativePath(root, subpath) : root
}
async function localGraphDirectory(host: GraphHost, root: string, scanRoot: string) {
  const directory = await resolveRuntimeAuthorizedPath(scanRoot, host.requireStore())
  if (!(await isDescendantOrEqualAsync(directory, await normalizeExistingPath(root)))) {
    throw new Error('Knowledge graph outside workspace')
  }
  return directory
}
export async function resolveGraphGenerationTarget(
  host: GraphHost,
  params: GraphRequest
): Promise<GraphGenerationTarget> {
  const target = await host.resolveRuntimeFileTarget(params.worktree)
  requireLocalRuntimeFileRoute(target)
  const root = target.worktree.path
  const directory = await localGraphDirectory(host, root, graphRoot(root, params.scanRoot))
  if (!(await stat(directory)).isDirectory()) {
    throw new Error('Expected a directory')
  }
  return {
    directory,
    ...(target.wslDistro ? { wslDistro: target.wslDistro } : {}),
    ...(target.localGitOptions ? { localGitOptions: target.localGitOptions } : {})
  }
}

export async function resolveGraphGenerationDirectory(host: GraphHost, params: GraphRequest) {
  return (await resolveGraphGenerationTarget(host, params)).directory
}
function graphCacheKey(scope: readonly string[], identity: unknown) {
  return JSON.stringify([...scope, identity])
}
async function readLocalGraph(
  host: GraphHost,
  directory: string,
  relativePath: string,
  signal?: AbortSignal,
  useCache = true,
  cacheScope?: readonly string[],
  retainBuffer = false
) {
  const path = joinWorktreeRelativePath(directory, relativePath)
  const file = await resolveRuntimeAuthorizedPath(path, host.requireStore())
  if (!(await isDescendantOrEqualAsync(file, directory))) {
    throw new Error('Knowledge graph outside scan root')
  }
  const { handle, stats } = await openLocalRegularFile(file)
  try {
    const key = useCache ? graphCacheKey(cacheScope!, [file, stats]) : undefined
    const cached = key ? cachedGraph(key) : undefined
    if (cached && !retainBuffer) {
      return cached
    }
    const { buffer } = await readNodeFileHandleWithinLimit(handle, GRAPH_BYTE_LIMIT, { signal })
    signal?.throwIfAborted()
    const parsed = graphFile(buffer)
    if (!parsed) {
      return null
    }
    if (key) {
      cacheGraph(key, parsed)
    }
    return retainBuffer ? parsed : { ...parsed, buffer: undefined }
  } finally {
    await handle.close()
  }
}
export async function graphDigestForGeneration(
  host: GraphHost,
  directory: string,
  signal: AbortSignal,
  domain = false
) {
  try {
    const path = domain ? DOMAIN_GRAPH_PATH : KNOWLEDGE_GRAPH_PATH
    return (await readLocalGraph(host, directory, path, signal, false))?.digest
  } catch (error) {
    if (isPathAbsentError(error) || error instanceof NodeFileReadTooLargeError) {
      return undefined
    }
    throw error
  }
}
export async function resolveGraphTarget(host: GraphHost, params: GraphRequest) {
  const target = await host.resolveRuntimeFileTarget(params.worktree)
  const root = target.worktree.path
  const scanRoot = graphRoot(root, params.scanRoot)
  const ssh = runtimeFileSshTargetId(target)
  const directory = ssh ? scanRoot : await localGraphDirectory(host, root, scanRoot)
  return {
    root,
    scanRoot,
    directory,
    ssh,
    worktreeId: target.worktree.id,
    executionHostId: target.executionHostId,
    wslDistro: target.wslDistro,
    localGitOptions: target.localGitOptions,
    isFolderWorkspace: target.isFolderWorkspace
  }
}
async function loadGraph(
  host: GraphHost,
  target: Awaited<ReturnType<typeof resolveGraphTarget>>,
  path: string,
  signal?: AbortSignal,
  retainBuffer = false
) {
  signal?.throwIfAborted()
  const { ssh, root, directory } = target
  if (!ssh) {
    return readLocalGraph(
      host,
      directory,
      path,
      signal,
      true,
      [target.executionHostId, target.worktreeId, root, directory, path],
      retainBuffer
    )
  }
  const bytes = await readDirectFile(
    ssh,
    root,
    joinWorktreeRelativePath(directory, path),
    GRAPH_BYTE_LIMIT,
    { signal }
  )
  signal?.throwIfAborted()
  const digest = createHash('sha256').update(bytes).digest('hex')
  const key = graphCacheKey(
    [target.executionHostId, target.worktreeId, target.root, target.directory, path],
    digest
  )
  const cached = cachedGraph(key)
  if (cached && !retainBuffer) {
    return cached
  }
  if (cached && retainBuffer) {
    return { ...cached, buffer: bytes }
  }
  const parsed = graphFile(bytes)
  if (parsed) {
    cacheGraph(key, parsed)
  }
  return parsed && !retainBuffer ? { ...parsed, buffer: undefined } : parsed
}

export async function currentGraphVersion(
  host: GraphHost,
  params: GraphRequest & { digest: string },
  signal?: AbortSignal
) {
  const target = await resolveGraphTarget(host, params)
  const file = await loadGraph(host, target, KNOWLEDGE_GRAPH_PATH, signal, params.save === true)
  signal?.throwIfAborted()
  if (file?.digest !== params.digest) {
    throw new Error('Knowledge graph changed. Reload the graph.')
  }
  return { ...file, target }
}
export async function queryKnowledgeGraph(
  host: GraphHost,
  params: GraphRequest,
  signal?: AbortSignal
): Promise<KnowledgeGraphResponse> {
  signal?.throwIfAborted()
  const target = await resolveGraphTarget(host, params)
  const { ssh, scanRoot, directory } = target
  const state = () => ({
    domain: params.domain,
    canGenerate: !ssh,
    generation: ssh ? undefined : getUnderstandAnythingGenerationProgress(directory)
  })
  let file: GraphFile | null
  let embeddedDomain = false
  try {
    try {
      file = await loadGraph(
        host,
        target,
        params.domain ? DOMAIN_GRAPH_PATH : KNOWLEDGE_GRAPH_PATH,
        signal
      )
    } catch (error) {
      if (!params.domain || !isPathAbsentError(error)) {
        throw error
      }
      file = await loadGraph(host, target, KNOWLEDGE_GRAPH_PATH, signal)
      if (!file || !Array.from(file.graph.nodes.values()).some((node) => node.type === 'domain')) {
        return { ...state(), status: 'missing' }
      }
      embeddedDomain = true
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (isPathAbsentError(error)) {
      return { ...state(), status: 'missing' }
    }
    if (
      error instanceof NodeFileReadTooLargeError ||
      (error instanceof Error && error.message === 'file_too_large')
    ) {
      return { ...state(), status: 'too-large' }
    }
    throw error
  }
  signal?.throwIfAborted()
  if (!file) {
    return { ...state(), status: 'invalid' }
  }
  const { graph, digest } = file
  const guide = params.domain
    ? graphDomains(graph, params.guideIndex ?? 0, params.nodeId)
    : params.guideIndex !== undefined
      ? graphTour(graph, params.guideIndex)
      : undefined
  const focus = params.canvas?.rootId && !params.domain ? undefined : guide?.nodes
  const canvas = params.canvas && knowledgeGraphCanvas(graph, scanRoot, params.canvas, focus)
  const nodeId =
    canvas && !canvas.nodes.some((node) => node.id === params.nodeId)
      ? canvas.nodes[0]?.id
      : params.nodeId
  return {
    ...state(),
    status: 'ready',
    info: graph.info,
    digest,
    guide,
    embeddedDomain,
    ...searchKnowledgeGraph(graph, params.query ?? '', params.limit),
    ...(canvas ? { canvas } : {}),
    ...(nodeId ? { detail: knowledgeGraphDetail(graph, nodeId, params.offset) } : {})
  }
}
