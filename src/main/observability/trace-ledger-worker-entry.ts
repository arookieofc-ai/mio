import { parentPort } from 'node:worker_threads'
import { installWorkerSendLedger } from '../worker-threads/worker-send-ledger'
import { TraceLedgerStore } from './trace-ledger-store'
import type {
  TraceLedgerWorkerRequest,
  TraceLedgerWorkerResponse,
  TraceLedgerWorkerResult
} from './trace-ledger-worker-protocol'

installWorkerSendLedger('mio-trace-ledger')

const stores = new Map<string, TraceLedgerStore>()

function getStore(dbPath: string): TraceLedgerStore {
  const existing = stores.get(dbPath)
  if (existing) {
    return existing
  }
  const opened = new TraceLedgerStore(dbPath)
  stores.set(dbPath, opened)
  return opened
}

function executeOperation(request: TraceLedgerWorkerRequest): TraceLedgerWorkerResult {
  const store = getStore(request.dbPath)
  const { op } = request
  switch (op.kind) {
    case 'upsertTrace':
      store.upsertTrace(op.input)
      return null
    case 'linkPullRequest':
      store.linkPullRequest(op.input)
      return null
    case 'recordEvent':
      store.recordEvent(op.input)
      return null
    case 'findPrLinkByNumber':
      return store.findPrLinkByNumber(op.prNumber, op.options)
    case 'cacheMergeCommitSha':
      store.cacheMergeCommitSha(op.prKey, op.sha)
      return null
    case 'resolveLocalQuery':
      return store.resolveLocalQuery(op.rawQuery, op.defaultRepoSlug)
    case 'getTraceSnapshot':
      return store.getTraceSnapshot(op.traceKey, op.resolution)
    case 'listTraceEvents':
      return store.listTraceEvents(op.input)
    case 'listRecentTraces':
      return store.listRecentTraces(op.limit)
  }
}

function handleRequest(request: TraceLedgerWorkerRequest): TraceLedgerWorkerResponse {
  try {
    return { id: request.id, ok: true, result: executeOperation(request) }
  } catch (error) {
    return {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

parentPort?.on('message', (request: TraceLedgerWorkerRequest) => {
  parentPort?.postMessage(handleRequest(request))
})

process.on('exit', () => {
  for (const store of stores.values()) {
    try {
      store.close()
    } catch {
      // Ignore close errors on worker teardown.
    }
  }
  stores.clear()
})
