import { mapSettledWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { RuntimeFileReadChunkResult } from '../../shared/file-content/runtime-file-read'
import { isBinaryBuffer } from '../../shared/file-preview/binary-buffer'
import { isQuickOpenQueryTooLarge } from '../../shared/quick-open/quick-open-path-search'
import { stripTerminalControl } from '../../shared/terminal/protocol/escape/terminal-control-stripping'
import type { RuntimeWorktreeRecord } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { canonicalWorktreeIdentity } from '../../shared/worktree/identity'
import {
  getOptionalPositiveIntegerFlag,
  getPresentNonNegativeIntegerFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import type { HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { getCallerExecutionHostId } from '../workspace-selection/caller-host-worktree-selection'
import { createLocalFileScorer, LocalEmbeddingError } from './local-file-embeddings'
import {
  lexicalPaths,
  rankSemanticPaths,
  selectFileContext,
  sourceCandidateLimit,
  type Candidate
} from './semantic-file-ranking'

const PATH_LIMIT = 50_000
const SOURCE_BYTES = 4096
const SOURCE_EXTENSION =
  /\.(?:[cm]?[jt]sx?|rs|go|py|java|kt|swift|rb|php|cs|c|cpp|h|hpp|css|html|vue|svelte|md|sql|sh|lua|scala|dart)$/i
const SENSITIVE_NAME =
  /(?:^|[/_.-])(?:secrets?|credentials?|passwords?|tokens?|private[-_]?key|id_rsa)(?:[/_.-]|$)/i

function eligiblePath(path: string): boolean {
  return (
    !/[:\\\p{Cc}]/u.test(path) && path.split('/').every((part) => part && !part.startsWith('.'))
  )
}

function rejectUnverifiedWorkspace(): never {
  throw new RuntimeClientError(
    'invalid_argument',
    'File semantic search requires a verified local workspace.'
  )
}

export function localSemanticWorktreeSelector({
  identity,
  hostId,
  id,
  runtimeOwnerEnvironmentId
}: Pick<
  RuntimeWorktreeRecord,
  'identity' | 'hostId' | 'id' | 'runtimeOwnerEnvironmentId'
>): string {
  if (
    runtimeOwnerEnvironmentId ||
    !identity?.instanceId ||
    identity.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
    (hostId !== undefined && hostId !== LOCAL_EXECUTION_HOST_ID) ||
    identity.key !== canonicalWorktreeIdentity({ ...identity, worktreeId: id })
  ) {
    rejectUnverifiedWorkspace()
  }
  return `identity:${identity.key}`
}

async function readSources(
  ctx: HandlerContext,
  worktree: string,
  preflightRuntimeId: string,
  candidates: Candidate[],
  count: number
) {
  const paths = candidates
    .filter(({ path }) => SOURCE_EXTENSION.test(path) && !SENSITIVE_NAME.test(path))
    .slice(0, count)
  const reads = await mapSettledWithConcurrency(paths, 4, async ({ path }) => {
    const { result } = await ctx.client.call<RuntimeFileReadChunkResult>(
      'files.readChunk',
      { worktree, relativePath: path, offset: 0, length: SOURCE_BYTES },
      { preflightRuntimeId }
    )
    const bytes = Buffer.from(result.contentBase64, 'base64')
    if (bytes.length !== result.bytesRead || bytes.length > SOURCE_BYTES || isBinaryBuffer(bytes)) {
      return null
    }
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: !result.eof })
    return { path, source }
  })
  return reads.flatMap((read) => (read.status === 'fulfilled' && read.value ? [read.value] : []))
}

type SearchResult = {
  method: 'bge-m3' | 'lexical' | 'empty'
  matches: Candidate[]
  pathsConsidered: number
  truncated: boolean
}

function formatSearch({ method, truncated, matches }: SearchResult): string {
  const header =
    method === 'lexical'
      ? 'Quick Open fallback (local BGE-M3 unavailable)'
      : method === 'empty'
        ? 'No eligible files'
        : 'Local BGE-M3 (approximate)'
  const rows = matches.map(({ path, line, context }) =>
    context ? `${path}:${line}\n${stripTerminalControl(context).replace(/\r/g, '')}` : path
  )
  return [header + (truncated ? ' (file list truncated)' : ''), ...rows].join('\n')
}

export async function searchSemanticFiles(
  ctx: HandlerContext,
  selectWorkspace: (ctx: HandlerContext) => Promise<string>
): Promise<void> {
  if (ctx.client.isRemote || getCallerExecutionHostId() !== LOCAL_EXECUTION_HOST_ID) {
    rejectUnverifiedWorkspace()
  }
  const query = getRequiredStringFlag(ctx.flags, 'query')
  const limit = getOptionalPositiveIntegerFlag(ctx.flags, 'limit') ?? 10
  const budget = getPresentNonNegativeIntegerFlag(ctx.flags, 'context-chars') ?? 0
  if (!query.trim() || isQuickOpenQueryTooLarge(query) || limit > 20 || budget > 8192) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Supply a nonempty query up to 2048 bytes, --limit 1 to 20 and --context-chars 0 to 8192.'
    )
  }
  let prefix = ''
  if (ctx.flags.has('path')) {
    const directory = getRequiredStringFlag(ctx.flags, 'path')
      .replaceAll('\\', '/')
      .replace(/\/$/, '')
    if (!eligiblePath(directory)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Use a project-relative directory without hidden or parent segments.'
      )
    }
    prefix = `${directory}/`
  }
  const selected = await ctx.client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
    worktree: await selectWorkspace(ctx),
    matchFolderWorkspaces: true
  })
  const preflightRuntimeId = selected._meta.runtimeId
  if (!preflightRuntimeId) {
    rejectUnverifiedWorkspace()
  }
  const worktree = localSemanticWorktreeSelector(selected.result.worktree)
  const listing = await ctx.client.call<string[]>(
    'files.listAll',
    {
      worktree,
      includeIgnored: false,
      followSymlinks: false,
      maxResults: PATH_LIMIT + 1
    },
    { preflightRuntimeId }
  )
  const paths = listing.result
    .slice(0, PATH_LIMIT)
    .filter((path) => path.startsWith(prefix) && eligiblePath(path))
  const result: SearchResult = {
    method: 'empty',
    matches: [],
    pathsConsidered: paths.length,
    truncated: listing.result.length > PATH_LIMIT
  }
  if (paths.length) {
    try {
      const score = await createLocalFileScorer(query)
      const candidates = await rankSemanticPaths(query, paths, score)
      result.matches = candidates.slice(0, limit)
      if (budget) {
        const sources = await readSources(
          ctx,
          worktree,
          preflightRuntimeId,
          candidates,
          sourceCandidateLimit(limit, budget)
        )
        const excerpts = await selectFileContext(sources, score, limit, budget)
        const included = new Set(excerpts.map((match) => match.path))
        result.matches = [
          ...excerpts,
          ...result.matches.filter((match) => !included.has(match.path))
        ].slice(0, limit)
      }
      result.method = 'bge-m3'
    } catch (error) {
      if (!(error instanceof LocalEmbeddingError)) {
        throw error
      }
      result.method = 'lexical'
      result.matches = lexicalPaths(query, paths, limit).map((path) => ({ path }))
    }
  }
  printResult({ ...listing, result }, ctx.json, formatSearch)
}
