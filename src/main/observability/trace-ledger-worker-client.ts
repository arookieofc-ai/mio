import path from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type {
  TraceEventRecord,
  TraceListItem,
  TracePrLink,
  TraceSnapshot
} from '../../shared/observability/trace-records'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { WorkerThreadRequestQueue } from '../worker-threads/worker-thread-request-queue'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import type {
  ResolvedTraceLookup,
  TraceLedgerClient,
  TraceLedgerOperation,
  TraceLedgerWorkerRequest,
  TraceLedgerWorkerResponse,
  TraceLedgerWorkerResult
} from './trace-ledger-worker-protocol'

const queue = new WorkerThreadRequestQueue<TraceLedgerWorkerRequest, TraceLedgerWorkerResponse>({
  factory: () =>
    spawnWorkerThread(
      resolveWorkerThreadEntryPath(
        currentWorkerEntryLayout(__dirname),
        'trace-ledger-worker-entry.js'
      ),
      { name: 'mio-trace-ledger' }
    ),
  idleTeardownMs: 60_000,
  maxConsecutiveDeaths: 2,
  queueCap: {
    maxQueuedCalls: 200,
    describeFull: () => 'Too many observability trace operations are queued.'
  },
  awaitRetirement: true,
  createUnavailableError: (message) =>
    new Error(`Observability trace worker unavailable: ${message}`),
  describeTimeout: (ms) => `Observability trace worker timed out after ${ms}ms.`,
  describeExit: (code) => `Observability trace worker exited with code ${code}.`,
  describeCrashLoop: (error) => `Observability trace worker exited repeatedly: ${error}`,
  onUnavailable: (error) => console.warn('[observability] trace worker unavailable:', error)
})

function resolveDefaultTraceDbPath(): string | null {
  try {
    return path.join(getAppEnvironment().getPath('userData'), 'observability-traces.db')
  } catch {
    return null
  }
}

async function callWorker(
  dbPath: string,
  op: TraceLedgerOperation
): Promise<TraceLedgerWorkerResult> {
  const response = await queue.dispatch((id) => ({ id, dbPath, op }), 10_000)
  if (!response.ok) {
    throw new Error(response.error)
  }
  return response.result
}

function isTracePrLink(value: TraceLedgerWorkerResult): value is TracePrLink {
  return value !== null && !Array.isArray(value) && 'prKey' in value && 'prNumber' in value
}

function isResolvedTraceLookup(value: TraceLedgerWorkerResult): value is ResolvedTraceLookup {
  return value !== null && !Array.isArray(value) && 'resolution' in value && !('trace' in value)
}

function isTraceSnapshot(value: TraceLedgerWorkerResult): value is TraceSnapshot {
  return value !== null && !Array.isArray(value) && 'trace' in value && 'pullRequests' in value
}

function isTraceEventsPage(
  value: TraceLedgerWorkerResult
): value is { events: TraceEventRecord[]; nextBeforeId: number | null } {
  return value !== null && !Array.isArray(value) && 'events' in value && 'nextBeforeId' in value
}

function isTraceList(value: TraceLedgerWorkerResult): value is TraceListItem[] {
  return Array.isArray(value)
}

export function createWorkerTraceLedgerClient(dbPath: string): TraceLedgerClient {
  return {
    async upsertTrace(input) {
      await callWorker(dbPath, { kind: 'upsertTrace', input })
    },
    async linkPullRequest(input) {
      await callWorker(dbPath, { kind: 'linkPullRequest', input })
    },
    async recordEvent(input) {
      await callWorker(dbPath, { kind: 'recordEvent', input })
    },
    async findPrLinkByNumber(prNumber, options) {
      const result = await callWorker(dbPath, { kind: 'findPrLinkByNumber', prNumber, options })
      return isTracePrLink(result) ? result : null
    },
    async cacheMergeCommitSha(prKey, sha) {
      await callWorker(dbPath, { kind: 'cacheMergeCommitSha', prKey, sha })
    },
    async resolveLocalQuery(rawQuery, defaultRepoSlug) {
      const result = await callWorker(dbPath, {
        kind: 'resolveLocalQuery',
        rawQuery,
        defaultRepoSlug
      })
      return isResolvedTraceLookup(result) ? result : null
    },
    async getTraceSnapshot(traceKey, resolution) {
      const result = await callWorker(dbPath, { kind: 'getTraceSnapshot', traceKey, resolution })
      return isTraceSnapshot(result) ? result : null
    },
    async listTraceEvents(input) {
      const result = await callWorker(dbPath, { kind: 'listTraceEvents', input })
      return isTraceEventsPage(result) ? result : { events: [], nextBeforeId: null }
    },
    async listRecentTraces(limit) {
      const result = await callWorker(dbPath, { kind: 'listRecentTraces', limit })
      return isTraceList(result) ? result : []
    }
  }
}

let defaultClient: TraceLedgerClient | null | undefined

export function getSharedTraceLedgerClient(): TraceLedgerClient | null {
  if (defaultClient !== undefined) {
    return defaultClient
  }
  const dbPath = resolveDefaultTraceDbPath()
  defaultClient = dbPath ? createWorkerTraceLedgerClient(dbPath) : null
  return defaultClient
}
