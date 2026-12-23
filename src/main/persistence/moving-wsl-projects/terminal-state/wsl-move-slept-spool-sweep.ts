import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { listWslMoveCutovers } from '../cutover-recovery/wsl-move-cutover-journal'
import { WSL_MOVE_SLEPT_SPOOL_DIR } from './wsl-move-slept-scrollback'

/**
 * At startup, before any move runs: spools of moves the journal no longer holds. A run killed
 * mid-pause is reset without its process, so it never disposed of its documents.
 */
export async function sweepOrphanedWslMoveSleptSpools(userDataPath: string): Promise<void> {
  let live: Set<string>
  let names: string[]
  try {
    live = new Set(listWslMoveCutovers(userDataPath).map((cutover) => cutover.migrationId))
    names = await readdir(join(userDataPath, WSL_MOVE_SLEPT_SPOOL_DIR))
  } catch {
    // An unreadable journal could still name one; a missing folder holds nothing.
    return
  }
  await Promise.all(
    names
      .filter((name) => !live.has(name))
      .map((name) =>
        rm(join(userDataPath, WSL_MOVE_SLEPT_SPOOL_DIR, name), {
          recursive: true,
          force: true
        })
      )
  )
}
