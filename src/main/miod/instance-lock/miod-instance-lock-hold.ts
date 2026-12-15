// Holding the lock means re-proving it on every heartbeat, not only at acquisition.
import { dirname, relative, isAbsolute } from 'node:path'
import { statSync, unlinkSync, utimesSync } from 'node:fs'
import { startMiodLockHeartbeat } from './miod-lock-clone-machine'
import { readBoundedLockFile } from './miod-instance-lock-reclaim'
import {
  describeLockHolder,
  parseMiodInstanceLockRecord,
  type MiodLockRecord
} from './miod-instance-lock-record'
import type { MiodUnexpectedExit } from '../../../shared/remote-runtime/miod-lifecycle/miod-unexpected-exit'

export type MiodInstanceLock = {
  readonly path: string
  readonly record: MiodLockRecord
  readonly previousUnexpectedExit: MiodUnexpectedExit | null
  /** `keepUnexpectedExit` puts back the crashed run's record this lock reclaimed, so the next
   * start still reports that run; for one-shot tools that must not consume the notice. */
  release(options?: { keepUnexpectedExit?: boolean }): void
}

const ownedProfileLocks = new Map<string, MiodLockRecord>()

export function ownsMiodProfileDirectory(directory: string, required?: MiodInstanceLock): boolean {
  for (const [path, record] of ownedProfileLocks) {
    const child = relative(dirname(path), directory)
    if (required && (record !== required.record || path !== required.path || child !== '')) {
      continue
    }
    if (child.startsWith('..') || isAbsolute(child)) {
      continue
    }
    const current = parseMiodInstanceLockRecord(readBoundedLockFile(path) ?? '')
    if (current?.nonce === record.nonce && current.pid === process.pid) {
      return true
    }
  }
  return false
}

type MiodLockBeat = 'held' | 'lost' | 'unproven'

function lockIsAbsent(lockPath: string): boolean {
  try {
    return !statSync(lockPath, { throwIfNoEntry: false })
  } catch {
    // Unstattable (e.g. a Windows delete-pending file) proves nothing; the next beat retries.
    return false
  }
}

/** Re-assert ownership: a removed lock lets the next starter in, so re-publish it or yield to its new holder. */
function beatMiodInstanceLock(
  lockPath: string,
  record: MiodLockRecord,
  publish: () => boolean
): MiodLockBeat {
  let current = readBoundedLockFile(lockPath)
  if (current === null && lockIsAbsent(lockPath)) {
    try {
      if (publish()) {
        console.warn(
          `[miod] The instance lock ${lockPath} was removed while miod ran; restored it.`
        )
        return 'held'
      }
    } catch (error) {
      console.warn('[miod] could not restore the removed instance lock:', error)
      return 'unproven'
    }
    // Another starter published between the read and the restore.
    current = readBoundedLockFile(lockPath)
  }
  const holder = parseMiodInstanceLockRecord(current ?? '')
  if (!holder) {
    // Starters refuse unreadable records, and torn ones show up as a new holder by the next beat.
    console.warn(`[miod] could not read the instance lock ${lockPath} to confirm ownership`)
    return 'unproven'
  }
  if (holder.nonce !== record.nonce) {
    console.error(
      `[miod] ${describeLockHolder(holder)} (pid ${holder.pid}) took over the instance lock ` +
        `${lockPath}.`
    )
    return 'lost'
  }
  try {
    const now = new Date()
    utimesSync(lockPath, now, now)
  } catch (error) {
    // A stalled heartbeat lets a machine sharing this machine-id take the lock.
    console.warn('[miod] could not refresh the instance lock heartbeat:', error)
  }
  return 'held'
}

export function holdMiodInstanceLock(
  lockPath: string,
  record: MiodLockRecord,
  publish: () => boolean,
  {
    previousUnexpectedExit,
    restoreReclaimedRecord,
    onExclusivityLost
  }: {
    previousUnexpectedExit: MiodUnexpectedExit | null
    /** Republishes the reclaimed record without overwriting a successor's lock. */
    restoreReclaimedRecord?: () => void
    onExclusivityLost: () => void
  }
): MiodInstanceLock {
  ownedProfileLocks.set(lockPath, record)
  let released = false
  const stopHeartbeat = startMiodLockHeartbeat(() => {
    if (beatMiodInstanceLock(lockPath, record, publish) === 'lost') {
      if (ownedProfileLocks.get(lockPath) === record) {
        ownedProfileLocks.delete(lockPath)
      }
      stopHeartbeat()
      onExclusivityLost()
    }
  })
  return {
    path: lockPath,
    record,
    previousUnexpectedExit,
    release: (options) => {
      if (released) {
        return
      }
      released = true
      if (ownedProfileLocks.get(lockPath)?.nonce === record.nonce) {
        ownedProfileLocks.delete(lockPath)
      }
      stopHeartbeat()
      // Re-read ownership before unlinking so a successor’s live runtime cannot be unlocked.
      const current = parseMiodInstanceLockRecord(readBoundedLockFile(lockPath) ?? '')
      if (!current || current.nonce !== record.nonce) {
        return
      }
      try {
        unlinkSync(lockPath)
      } catch {
        // Dead-PID leftovers can be reclaimed on the next start.
      }
      if (options?.keepUnexpectedExit && previousUnexpectedExit) {
        restoreReclaimedRecord?.()
      }
    }
  }
}
