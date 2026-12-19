import { stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import {
  knowledgeGraphCanvas,
  type CanvasQuery
} from '../../../shared/architecture/knowledge-graph-canvas'
import {
  KNOWLEDGE_GRAPH_PATH,
  knowledgeGraphDetail,
  parseKnowledgeGraph,
  searchKnowledgeGraph,
  type KnowledgeGraph,
  type KnowledgeGraphResponse
} from '../../../shared/architecture/understand-anything-graph'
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
import { requireLocalRuntimeFileRoute, runtimeFileSshTargetId } from './file-target'
import { joinWorktreeRelativePath } from './paths/runtime-relative-paths'
import { getUnderstandAnythingGenerationProgress } from './understand-anything-progress'

const GRAPH_BYTE_LIMIT = 32 * 1024 * 1024
export type GraphHost = Pick<RuntimeFileCommandHost, 'resolveRuntimeFileTarget' | 'requireStore'>
type GraphRequest = {
  worktree: string
  scanRoot?: string
  query?: string
  limit?: number
  nodeId?: string
  offset?: number
  canvas?: CanvasQuery
}

function decodeGraph(bytes: Buffer): KnowledgeGraph | null {
  try {
    return parseKnowledgeGraph(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return null
  }
}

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

export async function resolveGraphGenerationDirectory(host: GraphHost, params: GraphRequest) {
  const target = await host.resolveRuntimeFileTarget(params.worktree)
  requireLocalRuntimeFileRoute(target)
  const root = target.worktree.path
  const directory = await localGraphDirectory(host, root, graphRoot(root, params.scanRoot))
  if (!(await stat(directory)).isDirectory()) {
    throw new Error('Expected a directory')
  }
  return directory
}

// Recheck access and file identity on every request, even if the last parsed graph is still live.
type GraphFile = { graph: KnowledgeGraph; digest: string }
let lastGraph: { key: string; file: WeakRef<GraphFile> } | undefined

async function readLocalGraph(
  host: GraphHost,
  directory: string,
  signal?: AbortSignal,
  useCache = true
) {
  const path = joinWorktreeRelativePath(directory, KNOWLEDGE_GRAPH_PATH)
  const file = await resolveRuntimeAuthorizedPath(path, host.requireStore())
  if (!(await isDescendantOrEqualAsync(file, directory))) {
    throw new Error('Knowledge graph outside scan root')
  }
  const { handle, stats } = await openLocalRegularFile(file)
  try {
    const key = JSON.stringify([
      file,
      stats.dev,
      stats.ino,
      stats.size,
      stats.mtimeMs,
      stats.ctimeMs
    ])
    const cached = useCache && lastGraph?.key === key && lastGraph.file.deref()
    if (cached) {
      return cached
    }
    const { buffer } = await readNodeFileHandleWithinLimit(handle, GRAPH_BYTE_LIMIT, { signal })
    signal?.throwIfAborted()
    const graph = decodeGraph(buffer)
    if (!graph) {
      return null
    }
    const parsed = { graph, digest: createHash('sha256').update(buffer).digest('hex') }
    lastGraph = { key, file: new WeakRef(parsed) }
    return parsed
  } finally {
    await handle.close()
  }
}

export async function graphDigestForGeneration(
  host: GraphHost,
  directory: string,
  signal: AbortSignal
) {
  try {
    return (await readLocalGraph(host, directory, signal, false))?.digest
  } catch (error) {
    if (isPathAbsentError(error) || error instanceof NodeFileReadTooLargeError) {
      return undefined
    }
    throw error
  }
}

export async function queryKnowledgeGraph(
  host: GraphHost,
  params: GraphRequest,
  signal?: AbortSignal
): Promise<KnowledgeGraphResponse> {
  signal?.throwIfAborted()
  const target = await host.resolveRuntimeFileTarget(params.worktree)
  const root = target.worktree.path
  const scanRoot = graphRoot(root, params.scanRoot)
  const ssh = runtimeFileSshTargetId(target)
  const directory = ssh ? scanRoot : await localGraphDirectory(host, root, scanRoot)
  const state = () => ({
    canGenerate: !ssh,
    generation: ssh ? undefined : getUnderstandAnythingGenerationProgress(directory)
  })
  let graph: KnowledgeGraph | null
  try {
    signal?.throwIfAborted()
    if (ssh) {
      const path = joinWorktreeRelativePath(directory, KNOWLEDGE_GRAPH_PATH)
      const bytes = await readDirectFile(ssh, root, path, GRAPH_BYTE_LIMIT)
      signal?.throwIfAborted()
      graph = decodeGraph(bytes)
    } else {
      graph = (await readLocalGraph(host, directory, signal))?.graph ?? null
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
  if (!graph) {
    return { ...state(), status: 'invalid' }
  }
  const canvas = params.canvas && knowledgeGraphCanvas(graph, scanRoot, params.canvas)
  const nodeId =
    canvas && !canvas.nodes.some((node) => node.id === params.nodeId)
      ? canvas.nodes[0]?.id
      : params.nodeId
  return {
    ...state(),
    status: 'ready',
    info: graph.info,
    ...searchKnowledgeGraph(graph, params.query ?? '', params.limit),
    ...(canvas ? { canvas } : {}),
    ...(nodeId ? { detail: knowledgeGraphDetail(graph, nodeId, params.offset) } : {})
  }
}
