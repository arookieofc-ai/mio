import { resolve } from 'node:path'
import { ErrorCodes, ResponseError } from 'vscode-jsonrpc/node'
import { z } from 'zod'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../shared/concurrency/abort-signal-reason'
import { remoteRpcResultExceedsContentBudget } from '../../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import type {
  DirectoryCompareMode,
  DirectoryCompareResult
} from '../../../shared/rpc-contract/editor/openidea-directory-compare'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { normalizeRuntimeRelativePath } from '../../runtime/files/paths/runtime-relative-paths'
import { acquireOpenIdeaProject } from './openidea-project'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'
import { inspectWorkspaceResourcePath } from './openidea-resource-path'

const MAX_ROWS = 6_000
const MAX_COMPARE_BYTES = 512 * 1024 * 1024
const DEADLINE_MS = 40_000
const activeScans = new WeakSet<Awaited<ReturnType<typeof acquireOpenIdeaProject>>['server']>()

const rowsSchema = lazyZodSchema(() => {
  const entryKind = z.enum(['file', 'dir', 'symlink']).nullable()
  return z
    .array(
      z.object({
        path: z.string().min(1).max(4096),
        status: z.enum(['leftOnly', 'rightOnly', 'different', 'equal']),
        leftKind: entryKind,
        rightKind: entryKind
      })
    )
    .max(MAX_ROWS)
})

export async function compareOpenIdeaDirectories(
  binary: string,
  owner: OpenIdeaProjectOwner,
  paths: { left: string; right: string; mode: DirectoryCompareMode },
  budget: number | undefined,
  callerSignal?: AbortSignal
): Promise<DirectoryCompareResult> {
  const { root } = owner
  const budgetAbort = new AbortController()
  const signals = [budgetAbort.signal, AbortSignal.timeout(DEADLINE_MS)]
  if (callerSignal) {
    signals.push(callerSignal)
  }
  const signal = AbortSignal.any(signals)
  const folders = await Promise.all(
    [paths.left, paths.right].map((relativePath) =>
      inspectWorkspaceResourcePath(
        root,
        resolve(root, normalizeRuntimeRelativePath(relativePath, root))
      )
    )
  )
  const [left, right] = folders
  if (left.kind !== 'directory' || right.kind !== 'directory' || left.key === right.key) {
    throw new Error('Select two separate workspace directories to compare.')
  }
  throwIfSignalAborted(signal)
  const held = await acquireOpenIdeaProject(binary, owner)
  try {
    throwIfSignalAborted(signal)
    if (activeScans.has(held.server)) {
      throw new Error('A directory comparison is already running for this workspace.')
    }
    activeScans.add(held.server)
    const channel = held.server.outputChannel<{
      scanned: number
      total: number | null
      bytesRead: number
    }>(({ scanned, total, bytesRead }) => {
      if (scanned > MAX_ROWS * 2 || (total ?? 0) > MAX_ROWS || bytesRead > MAX_COMPARE_BYTES) {
        budgetAbort.abort()
      }
    })
    const cancel = () => {
      void held.server.invoke('cancel_request', { id: channel.id }, null).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const pending = held.server.invoke<unknown>(
        'fs_compare_directories',
        {
          left: left.path,
          right: right.path,
          mode: paths.mode,
          request: channel.id,
          onProgress: { $channel: channel.id }
        },
        null
      )
      const releaseScan = () => {
        activeScans.delete(held.server)
      }
      void pending.then(releaseScan, releaseScan)
      const reply = await waitForPromiseWithSignal(pending, signal)
      const rows = rowsSchema
        .parse(reply)
        .filter(
          ({ path }) =>
            normalizeRuntimeRelativePath(path, root) === path &&
            !path.includes('\0') &&
            !path.split('/').some((part) => part.toLowerCase() === '.git')
        )
      const result = { kind: 'compared', rows } as const
      return budget !== undefined && remoteRpcResultExceedsContentBudget(result, budget)
        ? { kind: 'limitReached' }
        : result
    } catch (error) {
      if (budgetAbort.signal.aborted) {
        return { kind: 'limitReached' }
      }
      if (error instanceof ResponseError && error.code === ErrorCodes.MethodNotFound) {
        return { kind: 'unavailable' }
      }
      throw error
    } finally {
      signal.removeEventListener('abort', cancel)
      channel.dispose()
    }
  } finally {
    held.release()
  }
}
