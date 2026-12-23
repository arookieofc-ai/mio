import { localSessionSearchScanRoots } from '../discovery/ai-vault-scan-roots'
import type { ChildProcess } from 'node:child_process'
import { forkProcess } from '@mio/process-host/fork-process'
import { existsSync } from 'node:fs'
import { totalmem } from 'node:os'
import type { AiVaultListResult } from '../../../shared/ai-vault/contracts/ai-vault-types'
import type {
  AiVaultSessionTitleRequest,
  AiVaultSessionTitlesResult
} from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import { withSpan } from '../../observability/tracer'

import { sessionSearchServiceInit } from '../../ai-vault-search/session-search-service-init'
import { getSessionParseCachePersistenceOptions } from '../parse-cache/session-parse-cache-options'
import { buildAiVaultServiceEnv } from './session-scanner-service-env'
import { AiVaultScannerServiceClient } from './session-scanner-service-client'
import { getAiVaultServiceEntryPath } from './session-scanner-service-entry-path'
import { lowerAiVaultServicePriority } from './session-scanner-service-priority'
import type {
  AiVaultServiceResultValue,
  AiVaultServiceScanOptions
} from './session-scanner-service-protocol'
import {
  requestLocalAiVaultScan,
  type LocalAiVaultScanProgressHandle
} from '../scan-lifecycle/ai-vault-local-scan-progress'

const AI_VAULT_SERVICE_HEAP_MB = 384
const AI_VAULT_SERVICE_HEAP_AFTER_OOM_MB = 1024

// A history that exhausted the default heap would exhaust it again on every Refresh.
function aiVaultServiceHeapMb(afterOutOfMemory: boolean): number {
  if (!afterOutOfMemory) {
    return AI_VAULT_SERVICE_HEAP_MB
  }
  // Small or containerized hosts give the scanner at most a quarter of their memory.
  const constrained = process.constrainedMemory()
  const memory = constrained > 0 ? Math.min(constrained, totalmem()) : totalmem()
  const quarterOfMemoryMb = Math.floor(memory / 4 / 1024 ** 2)
  return Math.max(
    AI_VAULT_SERVICE_HEAP_MB,
    Math.min(AI_VAULT_SERVICE_HEAP_AFTER_OOM_MB, quarterOfMemoryMb)
  )
}

export function spawnAiVaultServiceProcess(
  options: { afterOutOfMemory: boolean; helperProgram?: string } = { afterOutOfMemory: false }
): ChildProcess {
  const entryPath = getAiVaultServiceEntryPath()
  if (!existsSync(entryPath)) {
    throw new Error(`AI Vault service entry not found: ${entryPath}`)
  }
  const child = forkProcess({
    modulePath: options.helperProgram ? 'scanner' : entryPath,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    ...(options.helperProgram
      ? { execPath: options.helperProgram, execArgv: [] }
      : { execArgv: [`--max-old-space-size=${aiVaultServiceHeapMb(options.afterOutOfMemory)}`] }),
    env: buildAiVaultServiceEnv()
  })
  lowerAiVaultServicePriority(child.pid)
  child.unref()
  return child
}

let sharedClient: AiVaultScannerServiceClient | null = null
let idleTimeoutMs: number | undefined

/** Must run before the first request; the shared client reads it once. */
export function setAiVaultServiceIdleTimeoutMs(timeoutMs: number): void {
  idleTimeoutMs = timeoutMs
}

function getSharedClient(): AiVaultScannerServiceClient {
  sharedClient ??= new AiVaultScannerServiceClient({
    processFactory: spawnAiVaultServiceProcess,
    resolveSessionSearchRoots: localSessionSearchScanRoots,
    init: () => ({
      sessionParseCache: getSessionParseCachePersistenceOptions(),
      sessionSearch: sessionSearchServiceInit()
    }),
    onStderr: (text) => console.error('[ai-vault-service]', text.trimEnd()),
    idleTimeoutMs
  })
  return sharedClient
}

export function scanAiVaultSessionsInService(
  options: AiVaultServiceScanOptions,
  signal?: AbortSignal,
  progress?: LocalAiVaultScanProgressHandle
): Promise<AiVaultListResult> {
  return withSpan('aiVault.scan.service', async (span) => {
    const value = await requestLocalAiVaultScan(
      (listener) =>
        getSharedClient().request<
          Extract<AiVaultServiceResultValue, { operation: 'scan' }>['value']
        >({ type: 'request', operation: 'scan', options }, signal, listener),
      { progress }
    )
    span.setAttribute('serviceDurationMs', value.durationMs)
    span.setAttribute('sessions', value.result.sessions.length)
    return value.result
  })
}

export function resolveAiVaultSessionTitlesInService(
  requests: AiVaultSessionTitleRequest[],
  signal?: AbortSignal
): Promise<AiVaultSessionTitlesResult> {
  return getSharedClient().request({ type: 'request', operation: 'titles', requests }, signal)
}

export function invalidateAiVaultServiceCache(paths: string[]): Promise<void> {
  return sharedClient?.invalidate(paths) ?? Promise.resolve()
}

export function clearAiVaultServiceRestartCircuit(): void {
  sharedClient?.clearRestartCircuit()
}
