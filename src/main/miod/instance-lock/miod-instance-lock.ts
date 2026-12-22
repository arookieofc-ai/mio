// Lock before profile load to prevent concurrent writers; terminal daemons own separate endpoints
// and deliberately survive runtime lock release and restart.
import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { hostname, userInfo } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import {
  compareMiodProcessIdentity,
  readMiodProcessIncarnation,
  readMiodProcessName,
  readMiodProcessStartedAtMs,
  type MiodProcessIdentityVerdict,
  type MiodProcessIncarnation
} from './miod-process-start-time'
import {
  assertMiodDataRootIsPrivate,
  MiodInstanceLockError,
  type MiodDataRootPrivacyHooks
} from './miod-data-root-privacy'
import {
  hasErrorCode,
  isProcessAlive
} from '../../daemon/endpoint/identity/daemon-process-inspection'
import { profileStateAccessMachineIdentity } from '../../persistence/profile-state/access/profile-state-access-identity'
import { miodDataRootIsOnLocalDisk } from './miod-data-root-locality'
import type { MiodReclaimHintRuntime } from '../../../shared/remote-runtime/miod-lifecycle/miod-stale-lock-reclaim'
import { reclaimedUnexpectedExit } from '../host-lifecycle/miod-unexpected-exit'
import type { MiodUnexpectedExit } from '../../../shared/remote-runtime/miod-lifecycle/miod-unexpected-exit'
import {
  miodLockHolderLocality,
  miodLockHolderUnverifiableError
} from './miod-lock-holder-locality'
import { miodLockPeer, miodLockSelf, miodPeerIsLiveCloneMachine } from './miod-lock-clone-machine'
import {
  MAX_MIOD_LOCK_BYTES,
  readLockEntry,
  reclaimAndPublish,
  unlinkQuietly,
  type MiodLockRecoveryOwner
} from './miod-instance-lock-reclaim'
import {
  describeLockHolder,
  parseMiodInstanceLockRecord,
  type MiodLockRecord
} from './miod-instance-lock-record'
import { holdMiodInstanceLock, type MiodInstanceLock } from './miod-instance-lock-hold'

// Keep one ownership lock for upgraded profiles, including processes from older versions.
export const MIOD_LOCK_FILE_NAME = 'orcad.lock'
// Allow old torn writes time to complete before treating garbled records as abandoned.
const GARBLED_LOCK_GRACE_MS = 10_000

export type MiodInstanceLockHooks = MiodDataRootPrivacyHooks & {
  identity?: () => string
  version?: () => string
  now?: () => Date
  /** EPERM still proves the process exists. */
  processIsAlive?: (pid: number) => boolean
  startedAtMs?: (pid: number) => number | null
  incarnation?: (pid: number) => MiodProcessIncarnation | null
  ownerUid?: (pid: number) => number | null
  processName?: (pid: number) => string | null
  /** Only differs can reject a live PID’s identity. */
  holderIdentity?: (record: MiodLockRecord) => MiodProcessIdentityVerdict
  /** Desktop callers must first hold Electron’s single-instance lock to reclaim desktop records. */
  role?: 'miod' | 'desktop'
  /** Tighten and verify data-root permissions; defaults to on for the miod role only. */
  enforcePrivateDataRoot?: boolean
  machineIdentity?: () => string | null
  /** Establishes locality for legacy machine-less records. */
  dataRootIsOnLocalDisk?: (dataRoot: string) => boolean
  /** Explicit stale-reclaim confirmation permits judging otherwise unverifiable PIDs locally. */
  reclaimConfirmed?: (record: MiodLockRecord, role: 'holder' | 'recovery-owner') => boolean
  reclaimHintRuntime?: MiodReclaimHintRuntime | null
  bootStartedAtMs?: () => number | null
  /** Another process now holds the lock, so this one no longer has the data root to itself. */
  onExclusivityLost?: () => void
}

function defaultIdentity(): string {
  // POSIX names can repeat across containers; filesystem permissions enforce numeric UIDs.
  return process.platform === 'win32'
    ? (userInfo().username ?? 'unknown')
    : String(process.getuid?.() ?? 'unknown')
}

/** Reclaim dead holders only; preserve live or foreign-identity ownership. */
export function acquireMiodInstanceLock(
  dataRoot: string,
  hooks: MiodInstanceLockHooks = {}
): MiodInstanceLock {
  const identity = (hooks.identity ?? defaultIdentity)()
  const isAlive = hooks.processIsAlive ?? isProcessAlive
  const readStartedAt = hooks.startedAtMs ?? readMiodProcessStartedAtMs
  const readIncarnation = hooks.incarnation ?? readMiodProcessIncarnation
  const holderIdentity =
    hooks.holderIdentity ??
    ((holder: MiodLockRecord) =>
      compareMiodProcessIdentity(holder.pid, holder, {
        startedAtMs: readStartedAt,
        incarnation: readIncarnation,
        ownerUid: hooks.ownerUid,
        platform: hooks.platform
      }))

  try {
    mkdirSync(dataRoot, { recursive: true, mode: 0o700 })
  } catch (error) {
    throw new MiodInstanceLockError(
      'miod_data_root_unusable',
      `Cannot create the miod data root ${dataRoot}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  // Desktop profiles retain existing permissions; miod tightens its own roots.
  if (hooks.enforcePrivateDataRoot ?? (hooks.role ?? 'miod') === 'miod') {
    assertMiodDataRootIsPrivate(dataRoot, hooks)
  }

  const lockPath = join(dataRoot, MIOD_LOCK_FILE_NAME)
  const machineIdentity = (hooks.machineIdentity ?? profileStateAccessMachineIdentity)()
  const record: MiodLockRecord = {
    pid: process.pid,
    startedAtMs: readStartedAt(process.pid),
    ...readIncarnation(process.pid),
    identity,
    version: (hooks.version ?? (() => process.env.MIO_VERSION ?? 'unknown'))(),
    acquiredAt: (hooks.now ?? (() => new Date()))().toISOString(),
    nonce: randomUUID(),
    role: hooks.role ?? 'miod',
    ...(machineIdentity ? { machineIdentity } : {}),
    host: hostname()
  }
  const serialized = JSON.stringify(record)
  const platform = hooks.platform ?? process.platform
  const self = miodLockSelf(record, Date.parse(record.acquiredAt), hooks.bootStartedAtMs?.())

  // Stage then hard-link so canonical records are always complete and never overwrite a holder.
  const publishContents = (contents: string): boolean => {
    const staged = `${lockPath}.staged-${process.pid}-${randomUUID()}`
    try {
      writeFileSync(staged, contents, { flag: 'wx', mode: 0o600 })
      linkSync(staged, lockPath)
      return true
    } catch (error) {
      if (hasErrorCode(error, 'EEXIST')) {
        return false
      }
      throw new MiodInstanceLockError(
        'miod_data_root_unusable',
        `Cannot write the miod instance lock ${lockPath}: ${error instanceof Error ? error.message : String(error)}`
      )
    } finally {
      unlinkQuietly(staged)
    }
  }
  const publish = (): boolean => publishContents(serialized)

  const lockFor = (
    previousUnexpectedExit: MiodUnexpectedExit | null = null,
    reclaimedContents?: string
  ): MiodInstanceLock =>
    holdMiodInstanceLock(lockPath, record, publish, {
      previousUnexpectedExit,
      restoreReclaimedRecord: reclaimedContents
        ? () => {
            try {
              publishContents(reclaimedContents)
            } catch {
              // Losing the notice is better than failing the caller's release.
            }
          }
        : undefined,
      onExclusivityLost: hooks.onExclusivityLost ?? (() => {})
    })
  let existingContents: string | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    if (publish()) {
      return lockFor()
    }
    const entry = readLockEntry(lockPath)
    if (entry.state === 'present') {
      existingContents = entry.record
      break
    }
    if (entry.state === 'unreadable') {
      throw new MiodInstanceLockError(
        'miod_instance_lock_unreadable',
        `The miod instance lock at ${lockPath} is unreadable or larger than ${MAX_MIOD_LOCK_BYTES} bytes. Refusing to reclaim it without proof that its holder has exited. Stop miod and remove the stale lock manually.`
      )
    }
  }
  if (existingContents === null) {
    throw new MiodInstanceLockError(
      'miod_instance_lock_held',
      `The miod instance lock at ${lockPath} changed hands during acquisition. Retry.`
    )
  }

  const dataRootIsLocal = (): boolean =>
    (hooks.dataRootIsOnLocalDisk ?? miodDataRootIsOnLocalDisk)(dataRoot)
  const judgedHere = (holder: MiodLockRecord, role: 'holder' | 'recovery-owner'): boolean => {
    const peer = miodLockPeer(holder, role === 'holder' ? lockPath : null)
    const locality = miodLockHolderLocality(peer, self, dataRootIsLocal, platform)
    return (
      locality === 'local' || (locality === 'unknown' && !!hooks.reclaimConfirmed?.(holder, role))
    )
  }
  const recoveryOwner: MiodLockRecoveryOwner = {
    record: serialized,
    exited: (ownerRecord) => {
      const owner = parseMiodInstanceLockRecord(ownerRecord)
      return Boolean(
        owner &&
        owner.identity === identity &&
        judgedHere(owner, 'recovery-owner') &&
        (!isAlive(owner.pid) || holderIdentity(owner) === 'differs')
      )
    }
  }

  const existing = parseMiodInstanceLockRecord(existingContents)
  if (!existing) {
    // Old torn writes become reclaimable only after the writer grace period.
    if (garbledLockIsAbandoned(lockPath)) {
      reclaimAndPublish(lockPath, dataRoot, existingContents, publish, recoveryOwner)
      return lockFor()
    }
    throw new MiodInstanceLockError(
      'miod_instance_lock_held',
      `The miod instance lock at ${lockPath} is still being written by another process. Retry.`
    )
  }
  if (existing.identity !== identity) {
    throw new MiodInstanceLockError(
      'miod_instance_lock_foreign_identity',
      `The miod data root ${dataRoot} is locked by identity ${existing.identity} (pid ` +
        `${existing.pid}); this process runs as ${identity}. Two identities sharing one data ` +
        'root corrupts it. Give each its own MIO_USER_DATA.'
    )
  }
  const holder = miodLockPeer(existing, lockPath)
  if (!judgedHere(existing, 'holder')) {
    // Foreign/unverifiable PIDs prove neither absence nor reuse here.
    throw miodLockHolderUnverifiableError({
      holder: `${describeLockHolder(existing)} (pid ${existing.pid}, started ${existing.acquiredAt})`,
      foreign: miodLockHolderLocality(holder, self, dataRootIsLocal, platform) === 'foreign',
      ...(miodPeerIsLiveCloneMachine(holder, self, dataRootIsLocal, platform)
        ? { cloneMachine: { role: hooks.role ?? 'miod' } }
        : {}),
      dataRoot,
      lockPath,
      hintRuntime:
        hooks.reclaimHintRuntime !== undefined
          ? hooks.reclaimHintRuntime
          : hooks.role === 'desktop'
            ? null
            : { execPath: process.execPath, entry: process.argv[1] }
    })
  }
  // Electron’s already-held lock proves other desktop instances absent despite PID reuse.
  const staleDesktopRecord = hooks.role === 'desktop' && existing.role === 'desktop'
  const verdict = staleDesktopRecord || !isAlive(existing.pid) ? null : holderIdentity(existing)
  if (verdict === 'unproven' && !existing.bootId) {
    throw possiblyReusedPidError(lockPath, existing, hooks.processName ?? readMiodProcessName)
  }
  if (verdict !== null && verdict !== 'differs') {
    throw new MiodInstanceLockError(
      'miod_instance_lock_held',
      `${describeLockHolder(existing)} (pid ${existing.pid}, started ` +
        `${existing.acquiredAt || 'unknown'}) already owns the data root ${dataRoot}. Stop it ` +
        'before starting another, or use a different MIO_USER_DATA.'
    )
  }
  reclaimAndPublish(lockPath, dataRoot, existingContents, publish, recoveryOwner)
  return lockFor(reclaimedUnexpectedExit(existing, record, self.bootStartedAtMs), existingContents)
}

function possiblyReusedPidError(
  lockPath: string,
  existing: MiodLockRecord,
  processName: (pid: number) => string | null
): MiodInstanceLockError {
  const name = processName(existing.pid)
  const holder = existing.role === 'desktop' ? 'the Mio desktop app' : 'miod'
  return new MiodInstanceLockError(
    'miod_instance_lock_held',
    `The miod instance lock at ${lockPath} names pid ${existing.pid}, which is still running ` +
      `(as ${name ? `"${name}"` : 'an unknown program'}). This lock, written by ${holder} at ` +
      `${existing.acquiredAt}, does not record which boot it came from, so Mio cannot tell ` +
      `whether that process is still ${holder} or an unrelated program that reused the PID. ` +
      `If you are sure ${holder} is not running for this data root, delete ${lockPath} and ` +
      'try again, or use a different MIO_USER_DATA.'
  )
}

function garbledLockIsAbandoned(lockPath: string): boolean {
  try {
    return Date.now() - statSync(lockPath).mtimeMs > GARBLED_LOCK_GRACE_MS
  } catch {
    return false
  }
}
