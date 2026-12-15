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
import { getSharedTraceLedgerClient } from './trace-ledger-worker-client'
import type { ResolvedTraceLookup, TraceLedgerClient } from './trace-ledger-worker-protocol'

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
  client: TraceLedgerClient,
  query: string,
  options?: { workdir?: string; defaultRepoSlug?: string }
): Promise<ResolvedTraceLookup | null> {
  const local = await client.resolveLocalQuery(query, options?.defaultRepoSlug)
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
  const prLink = await client.findPrLinkByNumber(extracted.number, {
    provider: extracted.provider,
    repoSlug: extracted.repoSlug ?? options.defaultRepoSlug
  })
  if (!prLink) {
    return null
  }
  await client.cacheMergeCommitSha(prLink.prKey, parsed.sha)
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
  client: TraceLedgerClient | null = getSharedTraceLedgerClient()
): Promise<TraceSnapshot | null> {
  if (!client || !input.query.trim()) {
    return null
  }
  const resolved = await resolveTraceWithCommitPrFallback(client, input.query, {
    workdir: input.workdir,
    defaultRepoSlug: input.defaultRepoSlug
  })
  if (!resolved) {
    return null
  }
  return client.getTraceSnapshot(resolved.traceKey, resolved.resolution)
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
  client: TraceLedgerClient | null = getSharedTraceLedgerClient()
): Promise<TraceLogsResult | null> {
  if (!client || !input.query.trim()) {
    return null
  }
  const resolved = await resolveTraceWithCommitPrFallback(client, input.query, {
    workdir: input.workdir,
    defaultRepoSlug: input.defaultRepoSlug
  })
  if (!resolved) {
    return null
  }
  const page = await client.listTraceEvents({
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

export async function listRecentObservabilityTraces(
  limit?: number,
  client: TraceLedgerClient | null = getSharedTraceLedgerClient()
): Promise<TraceListItem[]> {
  return client ? client.listRecentTraces(limit) : []
}
