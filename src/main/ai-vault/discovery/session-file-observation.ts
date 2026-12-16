import type { Stats } from 'node:fs'
import type { AiVaultScanIssue } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { yieldToEventLoop } from '../../../shared/concurrency/event-loop-yield'
import { PrioritySemaphore } from '../../../shared/concurrency/priority-semaphore'
import { startsWithTwoPathSeparators } from '../../../shared/file-access/wsl-paths'
import { wslGatedStat } from '../../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import type { SessionSidecarObservation } from '../parse-cache/session-sidecar-stat'
import { scanIssueTextFromError } from '../parsing/session-scan-issues'
import { throwIfAiVaultScanCancelled } from '../scan-lifecycle/ai-vault-scan-cancellation'
import type { SessionDiscoveredFile } from './session-discovery-stat-cache'
import { isMissingTranscriptPathError } from './session-path-absence'

export const NATIVE_DISCOVERY_CONCURRENCY = 4
const SCOPE_YIELD_INTERVAL = 256
const nativeDiscoverySlots = new PrioritySemaphore(8)

export async function withNativeDiscoverySlot<T>(
  read: () => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  const release = await nativeDiscoverySlots.acquire(0, signal)
  try {
    return await read()
  } finally {
    release()
  }
}

export async function yieldScanInventory(index: number, signal?: AbortSignal): Promise<void> {
  if (index % SCOPE_YIELD_INTERVAL === 0) {
    await yieldToEventLoop()
  }
  throwIfAiVaultScanCancelled(signal)
}

export function createScopeStatReader(
  pathAt: (index: number) => string | undefined,
  signal?: AbortSignal
): (index: number, path: string) => Promise<Stats> {
  let start = 0
  let stats: PromiseSettledResult<Stats>[] = []
  return async (index, path) => {
    if (startsWithTwoPathSeparators(path)) {
      return wslGatedStat(path, 'scan', signal)
    }
    if (index >= start + stats.length) {
      const paths = [path]
      while (paths.length < NATIVE_DISCOVERY_CONCURRENCY) {
        const next = index + paths.length
        const candidate = next % SCOPE_YIELD_INTERVAL === 0 ? undefined : pathAt(next)
        if (
          candidate === undefined ||
          startsWithTwoPathSeparators(candidate) ||
          paths.includes(candidate)
        ) {
          break
        }
        paths.push(candidate)
      }
      start = index
      stats = await Promise.allSettled(
        paths.map((file) =>
          withNativeDiscoverySlot(() => wslGatedStat(file, 'scan', signal), signal)
        )
      )
    }
    throwIfAiVaultScanCancelled(signal)
    const result = stats[index - start]
    if (result.status === 'rejected') {
      throw result.reason
    }
    return result.value
  }
}

export type SessionFileObservation =
  | SessionDiscoveredFile
  | { issue: Omit<AiVaultScanIssue, 'agent' | 'kind' | 'executionHostId'> }

export async function directoryMtime(path: string, signal?: AbortSignal): Promise<number | null> {
  try {
    return (await wslGatedStat(path, 'scan', signal)).mtimeMs
  } catch {
    throwIfAiVaultScanCancelled(signal)
    return null
  }
}

export async function observeSessionFile(
  path: string,
  contentDependencyPath?: (path: string) => string | undefined | Promise<string | undefined>,
  signal?: AbortSignal
): Promise<SessionFileObservation> {
  try {
    const fileStat = await wslGatedStat(path, 'scan', signal)
    const sidecarPath = contentDependencyPath ? await contentDependencyPath(path) : undefined
    const sidecar = sidecarPath ? await observeSessionSidecar(sidecarPath, signal) : 'none'
    return {
      file: {
        path,
        mtimeMs: fileStat.mtimeMs,
        sizeBytes: fileStat.size,
        sidecar,
        dev: fileStat.dev,
        ino: fileStat.ino,
        nlink: fileStat.nlink
      },
      sidecarPath
    }
  } catch (err) {
    return { issue: { path, ...scanIssueTextFromError(err) } }
  }
}

/** Only missing sidecars are none; other stat failures stay unknown so cached enrichment can retry. */
export async function observeSessionSidecar(
  filePath: string | undefined,
  signal?: AbortSignal
): Promise<SessionSidecarObservation> {
  if (!filePath) {
    return 'none'
  }
  try {
    const fileStat = await wslGatedStat(filePath, 'scan', signal)
    return {
      path: filePath,
      mtimeMs: fileStat.mtimeMs,
      sizeBytes: fileStat.size
    }
  } catch (error) {
    return isMissingTranscriptPathError(error) ? 'none' : 'unknown'
  }
}
