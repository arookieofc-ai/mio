import { basename, join } from 'node:path'
import { relativePathInsideRoot } from '../../../../shared/file-access/cross-platform-path'
import { codexDatedRolloutRelativePath } from '../resume/codex-session-resume-home'

export type RolloutName = { path: string; root: string }

const ROLLOUT_THREAD_ID =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?\.jsonl(?:\.zst)?$/i

export const CODEX_ARCHIVED_DATED_ROLLOUT_NAME =
  /^rollout-(\d{4})-(\d{2})-(\d{2})T[^/\\:]+\.jsonl(?:\.zst)?$/

function toTrustedPathComparisonCopy(filePath: string): string | null {
  if (filePath.startsWith('\\\\.\\')) {
    return null
  }
  return filePath.startsWith('\\\\?\\')
    ? (filePath.match(/^\\\\\?\\([A-Za-z]:[\\/][\s\S]*)$/)?.[1] ?? null)
    : filePath
}

/** Returns the dated stem of a direct rollout child of `archived_sessions/`. */
export function codexArchivedRolloutDatedStem(
  archivedRoot: string,
  filePath: string
): string | null {
  const rootCopy = toTrustedPathComparisonCopy(archivedRoot)
  const pathCopy = toTrustedPathComparisonCopy(filePath)
  const relative = rootCopy && pathCopy ? relativePathInsideRoot(rootCopy, pathCopy) : null
  const match = relative ? CODEX_ARCHIVED_DATED_ROLLOUT_NAME.exec(relative) : null
  return match && relative
    ? `${match[1]}/${match[2]}/${match[3]}/${relative.replace(/\.zst$/, '')}`
    : null
}

/** The stable thread ID encoded in a rollout basename (before any `_<rolloutId>` revert suffix). */
export function codexRolloutThreadId(nameOrPath: string): string | null {
  return basename(nameOrPath).match(ROLLOUT_THREAD_ID)?.[1]?.toLowerCase() ?? null
}

/** The `YYYY/MM/DD/rollout-*.jsonl` stem in one of these homes; `.zst` maps to its `.jsonl`. */
export function rolloutStem(homes: readonly string[], filePath: string): string | null {
  for (const home of homes) {
    const relativePath = codexDatedRolloutRelativePath(join(home, 'sessions'), filePath)
    if (relativePath) {
      return relativePath.replace(/\.zst$/, '')
    }
  }
  return null
}

/** Resolves a dated stem from either `sessions/` or `archived_sessions/`. */
export function resolveRolloutStem(homes: readonly string[], filePath: string): string | null {
  const dated = rolloutStem(homes, filePath)
  if (dated) {
    return dated
  }
  for (const home of homes) {
    const archived = codexArchivedRolloutDatedStem(join(home, 'archived_sessions'), filePath)
    if (archived) {
      return archived
    }
  }
  return null
}

/** Codex compresses idle rollouts and history passes link them across homes, so match by name. */
export function rolloutNames(homes: readonly string[], stem: string): RolloutName[] {
  const parts = stem.split('/')
  const fileName = parts.at(-1) ?? stem
  return homes.flatMap((home) => {
    const sessions = join(home, 'sessions')
    const archived = join(home, 'archived_sessions')
    return [
      { path: join(sessions, ...parts), root: sessions },
      { path: `${join(sessions, ...parts)}.zst`, root: sessions },
      { path: join(archived, fileName), root: archived },
      { path: `${join(archived, fileName)}.zst`, root: archived }
    ]
  })
}
