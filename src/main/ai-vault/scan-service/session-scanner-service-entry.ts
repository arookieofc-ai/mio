import { setActiveSink } from '../../observability/tracer'
import { trimBoundedCollection } from '../../../shared/collections/bounded-collection'
import { requestSessionSearchRoots } from './session-scanner-service-root-request'
import { aiVaultScanWork, trackAiVaultScanProgress } from '../scan-lifecycle/ai-vault-scan-progress'
import type { AiVaultScanWork } from '../../../shared/ai-vault/scanning/ai-vault-scan-progress'
import type {
  AiVaultListResult,
  AiVaultSession
} from '../../../shared/ai-vault/contracts/ai-vault-types'
import { readAiVaultFirstUserPrompt } from '../prompts/session-first-user-prompt-read'
import {
  flushSessionParseCachePersist,
  initSessionParseCachePersistence
} from '../parse-cache/session-parse-cache-persistence'
import { scanAiVaultSessionsPaged } from '../session-scanner'
import { invalidateSessionParseCacheEntry } from '../parse-cache/session-parse-cache-store'
import { SessionScannerServiceSearch } from './session-scanner-service-search'
import {
  AI_VAULT_SERVICE_PROTOCOL_VERSION,
  aiVaultServiceLane,
  cacheServiceTitle,
  isAiVaultServiceRequest,
  type AiVaultServiceChildMessage,
  type AiVaultServiceParentMessage,
  type AiVaultServiceRequest,
  type AiVaultServiceResultValue
} from './session-scanner-service-protocol'
import {
  readAiVaultSessionTitlesFromFiles,
  type CachedAiVaultSessionTitle
} from '../session-titles/session-title-file-reader'
import { resolveHostReadableAiVaultTitleRequests } from '../session-titles/session-title-request-paths'
import { listLocalAiVaultSubagentSessions } from './session-subagent-reader'
import {
  noteWslDistroMayHaveStopped,
  noteWslDistroWoken
} from '../../wsl/discovery/wsl-background-distro-gate'
import { sendAiVaultServiceResult } from './session-scanner-service-result-stream'

if (!process.send) {
  throw new Error('AI Vault service requires a parent IPC channel.')
}

setActiveSink({
  push: (record) => process.send?.({ type: 'trace', record }),
  flush() {},
  close() {}
})

const controllers = new Map<number, AbortController>()
const cancelled = new Set<number>()
const pending = new Set<number>()
const titleIndex = new Map<string, CachedAiVaultSessionTitle>()
let titleIndexGeneration = 0
const invalidatedPaths = new Set<string>()
const sessionSearch = new SessionScannerServiceSearch(requestSessionSearchRoots)
let initialized = false
let shuttingDown = false
let cacheLane = Promise.resolve()
let interactiveLane = Promise.resolve()

function send(message: AiVaultServiceChildMessage): void {
  process.send?.(message)
}

function titleKey(request: { agent: string; sessionId: string }): string {
  return `${request.agent}\0${request.sessionId}`
}

async function scanReportingProgress(
  request: Extract<AiVaultServiceRequest, { operation: 'scan' }>,
  signal: AbortSignal
): Promise<{
  result: AiVaultListResult
  work: AiVaultScanWork | null
  pages?: (pageSize: number) => AsyncGenerator<AiVaultSession[]>
  unconfirmed?: true
}> {
  const stopProgress = trackAiVaultScanProgress(signal, (work) =>
    send({ type: 'progress', id: request.id, work })
  )
  try {
    const scan = await scanAiVaultSessionsPaged({ ...request.options, signal })
    return { ...scan, work: aiVaultScanWork(signal) }
  } finally {
    stopProgress()
  }
}

// An invalidation during paging cleared the title index; later pages must not refill it.
function cacheSessionTitles(sessions: readonly AiVaultSession[], generation: number): void {
  if (generation !== titleIndexGeneration) {
    return
  }
  for (const session of sessions) {
    if ((session.agent === 'claude' || session.agent === 'codex') && session.title.trim()) {
      cacheServiceTitle(titleIndex, {
        agent: session.agent,
        sessionId: session.sessionId,
        title: session.title.trim(),
        ...(session.titleKind ? { kind: session.titleKind } : { transcriptPath: session.filePath })
      })
    }
  }
}

async function executeRequest(
  request: AiVaultServiceRequest,
  signal: AbortSignal
): Promise<AiVaultServiceResultValue> {
  if (sessionSearch.handles(request)) {
    return sessionSearch.execute(request, signal)
  }
  if (request.operation === 'titles') {
    const requests = await resolveHostReadableAiVaultTitleRequests(request.requests, signal)
    return {
      operation: 'titles',
      value: await readAiVaultSessionTitlesFromFiles(requests, {
        signal,
        cache: {
          get: (entry) => titleIndex.get(titleKey(entry)) ?? null,
          set: (title) => cacheServiceTitle(titleIndex, title)
        }
      })
    }
  }
  // These readers ignore the abort signal; OPERATIONS_IGNORING_CANCEL in the deadline module relies on it.
  if (request.operation === 'subagents') {
    return {
      operation: 'subagents',
      value: await listLocalAiVaultSubagentSessions(request.request)
    }
  }
  if (request.operation === 'firstPrompt') {
    return {
      operation: 'firstPrompt',
      value: await readAiVaultFirstUserPrompt(request.request)
    }
  }
  const startedAt = performance.now()
  const { result, work, pages } = await scanReportingProgress(request, signal)
  return {
    operation: 'scan',
    value: { result, durationMs: performance.now() - startedAt, work },
    ...(pages ? { pages } : {})
  }
}

async function handleRequest(request: AiVaultServiceRequest): Promise<void> {
  const controller = new AbortController()
  controllers.set(request.id, controller)
  try {
    if (cancelled.delete(request.id)) {
      controller.abort()
    }
    const titleGeneration = titleIndexGeneration
    const value = await executeRequest(request, controller.signal)
    await sendAiVaultServiceResult(
      request.id,
      value,
      () => controller.signal.aborted,
      (sessions) => cacheSessionTitles(sessions, titleGeneration)
    )
  } catch (error) {
    send({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
      retryable: true
    })
  } finally {
    pending.delete(request.id)
    controllers.delete(request.id)
    cancelled.delete(request.id)
    for (const path of invalidatedPaths) {
      invalidateSessionParseCacheEntry(path)
    }
    // Stop re-evicting paths once every read that could overlap the invalidation has finished.
    if (controllers.size === 0) {
      invalidatedPaths.clear()
    }
  }
}

function queueRequest(request: AiVaultServiceRequest): void {
  if (pending.size >= 16) {
    send({
      type: 'error',
      id: request.id,
      message: 'AI Vault service queue is full.',
      retryable: true
    })
    return
  }
  pending.add(request.id)
  // Why: search deadlines and cancellation start at admission, independent of the interactive lane.
  if (sessionSearch.handles(request)) {
    void handleRequest(request)
    return
  }
  if (aiVaultServiceLane(request.operation) === 'interactive') {
    interactiveLane = interactiveLane.then(() => handleRequest(request))
    return
  }
  cacheLane = cacheLane.then(() => handleRequest(request))
}

async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return
  }
  shuttingDown = true
  for (const controller of controllers.values()) {
    controller.abort()
  }
  await sessionSearch.close()
  await Promise.allSettled([cacheLane, interactiveLane])
  await flushSessionParseCachePersist()
  process.disconnect?.()
}

process.on('message', (raw: AiVaultServiceParentMessage) => {
  if (raw?.type === 'init') {
    if (initialized || raw.protocol !== AI_VAULT_SERVICE_PROTOCOL_VERSION) {
      void shutdown()
      return
    }
    initialized = true
    if (raw.sessionParseCache) {
      initSessionParseCachePersistence(raw.sessionParseCache)
    }
    if (raw.sessionSearch) {
      sessionSearch.apply(raw.sessionSearch)
    }
    send({
      type: 'ready',
      protocol: AI_VAULT_SERVICE_PROTOCOL_VERSION,
      pid: process.pid
    })
    return
  }
  if (!initialized || shuttingDown) {
    return
  }
  if (raw?.type === 'cancel') {
    if (!pending.has(raw.id)) {
      return
    }
    cancelled.add(raw.id)
    controllers.get(raw.id)?.abort()
    return
  }
  if (raw?.type === 'invalidate') {
    for (const path of raw.paths) {
      invalidatedPaths.delete(path)
      invalidatedPaths.add(path)
      invalidateSessionParseCacheEntry(path)
    }
    trimBoundedCollection(invalidatedPaths, 4_096)
    titleIndex.clear()
    titleIndexGeneration++
    send({ type: 'invalidated', generation: raw.generation })
    return
  }
  if (raw?.type === 'sessionSearch') {
    sessionSearch.apply(raw.init)
    return
  }
  if (raw?.type === 'shutdown') {
    void shutdown()
    return
  }
  if (raw?.type === 'wslDistroNote' && typeof raw.distro === 'string') {
    if (raw.kind === 'stopped') {
      noteWslDistroMayHaveStopped(raw.distro)
    } else {
      noteWslDistroWoken(raw.distro)
    }
    return
  }
  if (isAiVaultServiceRequest(raw)) {
    queueRequest(raw)
  }
})

process.on('disconnect', () => void shutdown())
