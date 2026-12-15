import { mkdir } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { renameFileWithWindowsRetryAsync } from '../../../../shared/file-write/windows-retry-file-operations'
import {
  DirectoryLinkError,
  MERGE_PENDING_SUFFIX,
  isLinkedDirectory,
  lstatIfPresent,
  mergeDirectoryIntoLink
} from '../../../filesystem/merged-directory-link'
import {
  LINKED_MANAGED_HOME_MARKER,
  MANAGED_HOME_MARKER
} from '../../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import { COORDINATION_LOCK } from './codex-thread-lock-probe-scripts'
import {
  holdsThreadLock,
  keepsThreadLock,
  moveIdleThreadLockFolder,
  type LockFolderBusy,
  WRITER_LOCKS
} from './codex-thread-writer-locks'
import { writeSharedSqliteHome } from './codex-account-sqlite-home-config'
import {
  SET_ASIDE_ROLLOUTS_DIR,
  recordCodexHistoryLeftBehind
} from './codex-account-history-cleanup-manifest'
import { migrateStaleMemoriesLinks } from './codex-account-memories-migration'
import {
  compressedRolloutsFirst,
  holdsRolloutTwins,
  isRolloutTwinKeptFromStore
} from '../rollouts/codex-rollout-compressed-twin'
import { parseCodexRolloutThreadId } from '../rollouts/codex-rollout-thread-id'
import { createEmptyMarkerFile } from './codex-empty-marker-creation'
import {
  HISTORY_DIRECTORIES,
  STORE_DIRECTORIES,
  isSameDirectory,
  readDirectoryEntries,
  sharedDirectoryNames
} from './codex-account-history-shared-directories'

export { unshareCodexAccountHistory } from './codex-account-history-unshare'

/**
 * `shared` once the home's history resolves to the store; `incomplete` when it does but some entry
 * failed to move (a later pass retries it); `private` when a step refused.
 */
export type CodexAccountHistoryShareResult = 'shared' | 'incomplete' | 'private' | LockFolderBusy

export type CodexAccountHistoryShareArgs = {
  accountHome: string
  storeHome: string
  /** Where Codex keeps the store's databases, written into the home's config; null writes none. */
  sqliteHome: string | null
  /** Rollouts the store's index still has to learn, one empty file each, shared by every account. */
  indexPendingDir: string
  platform: NodeJS.Platform
  onWarning: (error: unknown) => void
}

// Recorded before the move, so a crash mid-move cannot strand a rollout without its marker.
async function recordIndexPending(pendingDir: string, path: string): Promise<void> {
  const entries = await readDirectoryEntries(path)
  if (entries.length === 0 && parseCodexRolloutThreadId(path)) {
    await mkdir(pendingDir, { recursive: true })
    await createEmptyMarkerFile(join(pendingDir, basename(path)))
    return
  }
  for (const entry of entries) {
    await recordIndexPending(pendingDir, join(path, entry.name))
  }
}

/** False when the home has no ownership marker; a link must never land in an unowned home. */
async function markHomeLinked(accountHome: string): Promise<boolean> {
  try {
    await renameFileWithWindowsRetryAsync(
      join(accountHome, MANAGED_HOME_MARKER),
      join(accountHome, LINKED_MANAGED_HOME_MARKER)
    )
    return true
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
  return (await lstatIfPresent(join(accountHome, LINKED_MANAGED_HOME_MARKER)))?.isFile() ?? false
}

/** Both history folders: Codex archives by moving a rollout between them. */
export async function isCodexAccountHistoryLinked(
  accountHome: string,
  storeHome: string
): Promise<boolean> {
  const linked = await Promise.all(
    [...HISTORY_DIRECTORIES].map((name) =>
      isLinkedDirectory(join(accountHome, name), join(storeHome, name))
    )
  )
  return linked.every(Boolean)
}

/**
 * Replaces the account home's folders with links into the store (the user's ~/.codex), moving
 * the home's own entries there first; the store's copy wins a name conflict and the home's copy
 * stays in `<folder>.mio-profile-merge`, and a rollout form the store must not hold beside its
 * twin waits in `.mio-set-aside-rollouts`. Nothing is deleted. Codex's databases follow once the
 * history is linked.
 */
export async function shareCodexAccountHistory(
  args: CodexAccountHistoryShareArgs
): Promise<CodexAccountHistoryShareResult> {
  if (await isSameDirectory(args.accountHome, args.storeHome)) {
    // Linking the store into itself would park its history in a pending folder.
    return 'private'
  }
  // An older build's recursive removal would follow a junction and delete the store's history.
  if (args.platform === 'win32' && !(await markHomeLinked(args.accountHome))) {
    return 'private'
  }
  // A thread lock a merge kept apart guards that thread beside the store's own lock.
  const keptLocks = join(args.accountHome, `${WRITER_LOCKS}${MERGE_PENDING_SUFFIX}`)
  if ((await keepsThreadLock(keptLocks)) && (await holdsThreadLock(keptLocks))) {
    return 'busy'
  }
  const accountLocks = join(args.accountHome, WRITER_LOCKS)
  const storeLocks = join(args.storeHome, WRITER_LOCKS)
  await Promise.all(
    [WRITER_LOCKS, ...STORE_DIRECTORIES].map((name) =>
      mkdir(join(args.storeHome, name), { recursive: true })
    )
  )
  let failed = false
  const onWarning = (error: unknown): void => {
    // A kept conflict is final; anything else left an entry behind for a later pass.
    failed ||= !(error instanceof DirectoryLinkError && error.code === 'retained-conflict')
    args.onWarning(error)
  }
  const link = (name: string) =>
    mergeDirectoryIntoLink({
      source: join(args.accountHome, name),
      destination: join(args.storeHome, name),
      platform: args.platform,
      onWarning,
      beforeShare: HISTORY_DIRECTORIES.has(name)
        ? (path) => recordIndexPending(args.indexPendingDir, path)
        : undefined,
      ...(HISTORY_DIRECTORIES.has(name) && {
        setAsidePath: async (from: string, to: string) =>
          (await isRolloutTwinKeptFromStore(from, to))
            ? join(
                args.accountHome,
                SET_ASIDE_ROLLOUTS_DIR,
                name,
                relative(join(args.storeHome, name), to)
              )
            : null,
        movesWhole: async (folder: string) => !(await holdsRolloutTwins(folder)),
        // The `.zst` reaches the store first, so its `.jsonl` is set aside only beside it.
        entryOrder: compressedRolloutsFirst
      }),
      // A thread lock is never dropped unproven; only an empty coordination file is.
      dropEmptyConflicts: name.endsWith('-locks')
        ? (path) => name !== WRITER_LOCKS || basename(path) === COORDINATION_LOCK
        : undefined
    })
  // Once linked, both names are one folder: no twin can exist, so there is nothing to hold.
  if (!(await isLinkedDirectory(accountLocks, storeLocks))) {
    try {
      // A held lock file moves by hard link, so its inode keeps guarding the thread.
      const moved = await moveIdleThreadLockFolder(args.accountHome, args.storeHome, () =>
        link(WRITER_LOCKS)
      )
      if (moved !== 'moved') {
        const shared =
          moved === 'held' && (await isCodexAccountHistoryLinked(args.accountHome, args.storeHome))
        return shared ? 'shared' : moved === 'held' ? 'busy' : moved
      }
    } catch (error) {
      onWarning(error)
      return 'private'
    }
  }
  // A user's own link elsewhere would split the lock namespace from the history's.
  if (!(await isLinkedDirectory(accountLocks, storeLocks))) {
    return 'private'
  }
  // A thread locked in both homes since the check: history stays apart until that lock is free.
  if (await keepsThreadLock(keptLocks)) {
    return 'busy'
  }
  if (
    !(await migrateStaleMemoriesLinks({
      accountHome: args.accountHome,
      storeHome: args.storeHome,
      platform: args.platform,
      onWarning
    }))
  ) {
    failed = true
  }
  for (const name of await sharedDirectoryNames(args.storeHome, args.accountHome)) {
    try {
      await link(name)
    } catch (error) {
      onWarning(error)
    }
  }
  if (!(await isCodexAccountHistoryLinked(args.accountHome, args.storeHome))) {
    return 'private'
  }
  await writeSharedSqliteHome(args.accountHome, args.sqliteHome)
  const result = failed ? 'incomplete' : 'shared'
  await recordCodexHistoryLeftBehind({
    accountHome: args.accountHome,
    storeHome: args.storeHome,
    outcome: result,
    databasesMovedToStore: args.sqliteHome !== null
  }).catch(args.onWarning)
  return result
}

/** Rollout file names whose rows the store's index still owes. */
export async function listCodexIndexPendingRollouts(pendingDir: string): Promise<string[]> {
  return (await readDirectoryEntries(pendingDir))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
}
