import { mkdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isLinkedDirectory,
  lstatIfPresent,
  removeDirectoryLink
} from '../../../filesystem/merged-directory-link'
import { writeSharedSqliteHome } from './codex-account-sqlite-home-config'
import {
  PRE_SHARE_DATABASES_DIR,
  recordCodexHistoryLeftBehind
} from './codex-account-history-cleanup-manifest'
import { setAsideCodexDatabases } from './codex-account-databases-set-aside'
import { migrateStaleMemoriesLinks } from './codex-account-memories-migration'
import { createEmptyMarkerFile } from './codex-empty-marker-creation'
import {
  isSameDirectory,
  isSharedDirectoryName,
  readDirectoryEntries
} from './codex-account-history-shared-directories'

// Linked before any history, so a home never writes shared rollouts under private locks.
// Present from the first unlinked folder until the databases moved aside, so a retry finishes.
const UNSHARE_PENDING = '.mio-unshare-pending'

/**
 * Sharing turned off: later conversations stay private. History links become fresh empty folders,
 * stale memories links from older builds copy back into real folders, and the home's pre-share
 * databases (they list files that now live in the store) move aside so Codex starts a private
 * index. History already shared stays in the store. False when a link or migration stayed.
 */
export async function unshareCodexAccountHistory(args: {
  accountHome: string
  storeHome: string
  platform?: NodeJS.Platform
  onWarning: (error: unknown) => void
}): Promise<boolean> {
  let memoriesMigrated = true
  if (!(await isSameDirectory(args.accountHome, args.storeHome))) {
    memoriesMigrated = await migrateStaleMemoriesLinks({
      accountHome: args.accountHome,
      storeHome: args.storeHome,
      platform: args.platform ?? process.platform,
      onWarning: args.onWarning
    })
  }
  let unlinked = false
  let unshareComplete = true
  for (const entry of await readDirectoryEntries(args.accountHome)) {
    const link = join(args.accountHome, entry.name)
    if (
      !isSharedDirectoryName(entry.name) ||
      // Lock folders stay shared: swapping them could split a live writer's namespace.
      entry.name.endsWith('-locks') ||
      !(await isLinkedDirectory(link, join(args.storeHome, entry.name)))
    ) {
      continue
    }
    try {
      if (!unlinked) {
        await createEmptyMarkerFile(join(args.accountHome, UNSHARE_PENDING))
      }
      await removeDirectoryLink(link)
      await mkdir(link)
      unlinked = true
    } catch (error) {
      unshareComplete = false
      args.onWarning(error)
    }
  }
  await writeSharedSqliteHome(args.accountHome, null)
  const pending = join(args.accountHome, UNSHARE_PENDING)
  if (!unlinked && !(await lstatIfPresent(pending))) {
    return memoriesMigrated && unshareComplete
  }
  const holding = join(args.accountHome, PRE_SHARE_DATABASES_DIR, String(Date.now()))
  if (!(await setAsideCodexDatabases(args.accountHome, holding, args.onWarning))) {
    unshareComplete = false
  }
  if (unshareComplete) {
    await unlink(pending)
  }
  await recordCodexHistoryLeftBehind({
    accountHome: args.accountHome,
    storeHome: args.storeHome,
    outcome: 'unshared',
    databasesMovedToStore: false
  }).catch(args.onWarning)
  return memoriesMigrated && unshareComplete
}
