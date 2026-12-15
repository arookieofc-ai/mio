import { runProcess } from '@mio/process-host'
import {
  extractPrFromCommitMessage,
  parseTraceQuery
} from '../../shared/observability/trace-identity'
import type {
  TraceEventKind,
  TraceListItem,
  TraceLogsResult,
  TraceSnapshot
} from '../../shared/observability/trace-records'
import {
  getSharedTraceLedgerStore,
  type ResolvedTraceLookup,
  type TraceLedgerStore
} from './trace-ledger-store'

async function readSingleCommitMessage(workdir: string, sha: string): Promise<string | null> {
  try {
    // O(1) single-object lookup; never scans repository history.
    const result = await runProcess({
      program: 'git',
      args: ['--no-pager', 'log', '-1', '--no-color', '--format=%B', sha],
      cwd: workdir,
      timeoutMs: 5_000
    })
    return result.code === 0 && result.stdout?.trim() ? result.stdout.trim() : null
  } catch {
    return null
  }
}

export async function resolveTraceWithCommitPrFallback(
  store: TraceLedgerStore,
  query: string,
  options?: { workdir?: string; defaultRepoSlug?: string }
): Promise<ResolvedTraceLookup | null> {
  const local = store.resolveLocalQuery(query, options?.defaultRepoSlug)
  if (local) {
    return local
  }
  const parsed = parseTraceQuery(query, options?.defaultRepoSlug)
  if (parsed.kind !== 'sha' || !options?.workdir?.trim()) {
    return null
  }
  const commitMessage = await readSingleCommitMessage(options.workdir, parsed.sha)
  if (!commitMessage) {
    return null
  }
  const extracted = extractPrFromCommitMessage(commitMessage)
  if (!extracted) {
    return null
  }
  const prLink = store.findPrLinkByNumber(extracted.number, {
    provider: extracted.provider,
    repoSlug: extracted.repoSlug ?? options.defaultRepoSlug
  })
  if (!prLink) {
    return null
  }
  store.cacheMergeCommitSha(prLink.prKey, parsed.sha)
  return {
    traceKey: prLink.traceKey,
    resolution: {
      query,
      resolvedVia: 'commit-subject-pr',
      matchedPrKey: prLink.prKey,
      matchedCommitSha: parsed.sha,
      commitSubject: commitMessage.split(/\r?\n/, 1)[0]?.trim()
    }
  }
}

export async function showObservabilityTrace(
  input: { query: string; workdir?: string; defaultRepoSlug?: string },
  store: TraceLedgerStore | null = getSharedTraceLedgerStore()
): Promise<TraceSnapshot | null> {
  if (!store || !input.query.trim()) {
    return null
  }
  const resolved = await resolveTraceWithCommitPrFallback(store, input.query, {
    workdir: input.workdir,
    defaultRepoSlug: input.defaultRepoSlug
  })
  if (!resolved) {
    return null
  }
  return store.getTraceSnapshot(resolved.traceKey, resolved.resolution)
}

export async function listObservabilityTraceLogs(
  input: {
    query: string
    kind?: TraceEventKind
    limit?: number
    beforeId?: number
    workdir?: string
    defaultRepoSlug?: string
  },
  store: TraceLedgerStore | null = getSharedTraceLedgerStore()
): Promise<TraceLogsResult | null> {
  if (!store || !input.query.trim()) {
    return null
  }
  const resolved = await resolveTraceWithCommitPrFallback(store, input.query, {
    workdir: input.workdir,
    defaultRepoSlug: input.defaultRepoSlug
  })
  if (!resolved) {
    return null
  }
  const page = store.listTraceEvents({
    traceKey: resolved.traceKey,
    kind: input.kind,
    limit: input.limit,
    beforeId: input.beforeId
  })
  return {
    resolution: resolved.resolution,
    traceKey: resolved.traceKey,
    ...page
  }
}

export function listRecentObservabilityTraces(
  limit?: number,
  store: TraceLedgerStore | null = getSharedTraceLedgerStore()
): TraceListItem[] {
  return store ? store.listRecentTraces(limit) : []
}
