import { randomUUID } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { durableWriteTempPath, writeFileDurableSync } from '../../../filesystem/durable-file-write'
import type {
  BrowserIdentityModeSetResult,
  BrowserIdentityModeSnapshot,
  BrowserIdentityModeStatus,
  BrowserUserAgentMode
} from '../../../../shared/browser/identity/browser-user-agent-mode'
import {
  BROWSER_IDENTITY_MODE_VERSION,
  browserIdentityModeRecordPath,
  type BrowserIdentityModeRecord
} from './browser-identity-mode-record'

// Single writer: appliedMode is fixed this launch; configuredMode takes effect after restart.

type BrowserIdentityModeStore = {
  userDataPath: string
  snapshot: BrowserIdentityModeSnapshot
}

let modeStore: BrowserIdentityModeStore | null = null
const snapshotListeners = new Set<(snapshot: BrowserIdentityModeSnapshot) => void>()
let modeWriteChain: Promise<unknown> = Promise.resolve()

function enqueueModeWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = modeWriteChain.then(task, task)
  modeWriteChain = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

function writeRecord(userDataPath: string, record: BrowserIdentityModeRecord): void {
  const filePath = browserIdentityModeRecordPath(userDataPath)
  writeFileDurableSync(
    durableWriteTempPath(filePath),
    filePath,
    `${JSON.stringify(record, null, 2)}\n`
  )
}

/** Back up unhealthy bytes before reset; refuse to reuse an existing backup path. */
async function backupUnhealthyRecord(userDataPath: string): Promise<string> {
  const filePath = browserIdentityModeRecordPath(userDataPath)
  const bytes = await readFile(filePath)
  const backupPath = `${filePath}.${Date.now()}.${randomUUID().slice(0, 8)}.bak`
  const backupExists = await access(backupPath).then(
    () => true,
    () => false
  )
  if (backupExists) {
    throw new Error(`Browser identity backup ${backupPath} already exists`)
  }
  writeFileDurableSync(durableWriteTempPath(backupPath), backupPath, bytes)
  return backupPath
}

export function isBrowserIdentityModeStoreInitialized(): boolean {
  return modeStore !== null
}

function requireModeStore(): BrowserIdentityModeStore {
  if (!modeStore) {
    throw new Error('Browser identity mode store is not initialized')
  }
  return modeStore
}

export function getBrowserIdentityModeSnapshot(): BrowserIdentityModeSnapshot {
  return requireModeStore().snapshot
}

export function getBrowserIdentityModeStatus(): BrowserIdentityModeStatus {
  return {
    identity: getBrowserIdentityModeSnapshot()
  }
}

function notifySnapshotListeners(snapshot: BrowserIdentityModeSnapshot): void {
  for (const listener of snapshotListeners) {
    try {
      listener(snapshot)
    } catch (error) {
      console.error('[browser-identity] Snapshot listener failed:', error)
    }
  }
}

/** Serializes mode mutations across async backup/persistence steps. */
export function setBrowserIdentityMode(
  mode: BrowserUserAgentMode,
  options: { reset?: boolean } = {}
): Promise<BrowserIdentityModeSetResult> {
  return enqueueModeWrite(async () => {
    const store = requireModeStore()
    const current = store.snapshot
    if (current.configuredMode === null) {
      // Unhealthy or newer data needs an explicit reset and a successful backup.
      if (!options.reset) {
        return {
          ok: false,
          error: {
            code: 'browser_identity_reset_required',
            message:
              current.state === 'future'
                ? 'Browser identity data was written by a newer Mio; update Mio, or reset it explicitly to overwrite it.'
                : `Browser identity data is ${current.state}; reset it explicitly to overwrite it.`
          },
          identity: current
        }
      }
      try {
        await backupUnhealthyRecord(store.userDataPath)
      } catch (error) {
        return {
          ok: false,
          error: {
            code: 'browser_identity_backup_failed',
            message: error instanceof Error ? error.message : String(error)
          },
          identity: current
        }
      }
    }
    const record: BrowserIdentityModeRecord = {
      version: BROWSER_IDENTITY_MODE_VERSION,
      mode,
      explicitSelection: true,
      // Kept for older builds that parse records without migrationNoticePending as corrupt.
      migrationNoticePending: false
    }
    try {
      writeRecord(store.userDataPath, record)
    } catch (error) {
      // Publish the new snapshot only after the write succeeds.
      return {
        ok: false,
        error: {
          code: 'browser_identity_write_failed',
          message: error instanceof Error ? error.message : String(error)
        },
        identity: current
      }
    }
    const identity: BrowserIdentityModeSnapshot = {
      state: 'valid',
      appliedMode: current.appliedMode,
      configuredMode: mode,
      explicitSelection: true,
      restartRequired: mode !== current.appliedMode
    }
    store.snapshot = identity
    notifySnapshotListeners(identity)
    return { ok: true, identity }
  })
}
