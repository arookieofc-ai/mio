import { createHash } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  compareKnowledgeGraphs,
  type GraphComparison
} from '../../../shared/architecture/knowledge-graph-diff'
import { parseKnowledgeGraph } from '../../../shared/architecture/understand-anything-graph'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import {
  durableWriteTempPath,
  syncDirectory,
  writeTempFileDurable
} from '../../filesystem/durable-file-write'
import { isPathAbsentError } from '../../filesystem/local-file-io/filesystem-path-containment'
import { getProfileUserDataPath } from '../../mio-profiles/profile-storage-paths'
import { renameFileWithWindowsRetryAsync } from '../../../shared/file-write/windows-retry-file-operations'
import {
  currentGraphVersion,
  GRAPH_BYTE_LIMIT,
  type GraphHost
} from './architecture-knowledge-graph'

export async function compareGraphBaseline(
  host: GraphHost,
  params: { worktree: string; scanRoot?: string; digest: string; save?: boolean; offset?: number },
  signal?: AbortSignal
): Promise<GraphComparison | null> {
  const current = await currentGraphVersion(host, params, signal)
  const { worktreeId, directory, ssh } = current.target
  const key = createHash('sha256')
    .update(JSON.stringify([ssh, worktreeId, directory]))
    .digest('hex')
  const profile = host.requireStore().getProfileStorageDirectory?.() ?? getProfileUserDataPath()
  const folder = join(profile, 'architecture-graphs')
  const path = join(folder, `${key}.json`)
  if (params.save) {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const buffer = 'buffer' in current ? current.buffer : undefined
    if (!buffer) {
      throw new Error('Knowledge graph bytes unavailable')
    }
    const temporary = durableWriteTempPath(path)
    let published = false
    try {
      await writeTempFileDurable(temporary, buffer, 0o600)
      published = await renameFileWithWindowsRetryAsync(
        temporary,
        path,
        async () => {
          await currentGraphVersion(host, params, signal)
          return !signal?.aborted
        },
        { signal }
      )
      if (published) {
        await syncDirectory(folder)
      }
    } finally {
      if (!published) {
        await rm(temporary, { force: true }).catch(() => {})
      }
    }
    if (!published) {
      signal?.throwIfAborted()
      throw new Error('Knowledge graph changed. Reload the graph.')
    }
    signal?.throwIfAborted()
  }
  let saved
  try {
    saved = await readNodeFileWithinLimit(path, GRAPH_BYTE_LIMIT, { regularFileOnly: true, signal })
  } catch (error) {
    if (isPathAbsentError(error) && !params.save) {
      return null
    }
    throw error
  }
  const digest = createHash('sha256').update(saved.buffer).digest('hex')
  const graph =
    digest === current.digest
      ? current.graph
      : parseKnowledgeGraph(new TextDecoder('utf-8', { fatal: true }).decode(saved.buffer))
  const { analyzedAt, gitCommitHash } = graph.info.project
  return {
    baseline: { digest, analyzedAt, commit: gitCommitHash, savedAt: saved.stats.mtimeMs },
    ...compareKnowledgeGraphs(graph, current.graph, params.offset)
  }
}
