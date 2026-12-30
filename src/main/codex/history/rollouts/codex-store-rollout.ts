import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isLegacySharedCodexHome } from '../../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import {
  hostCodexSessionsDirs,
  resolveSessionFilePath
} from '../../../native-chat/session-file-resolver'
import {
  COMPRESSED_ROLLOUT_SUFFIX,
  plainWins,
  preferPlainRolloutTwin
} from './codex-rollout-compressed-twin'
import { parseCodexRolloutThreadId } from './codex-rollout-thread-id'
import { listCodexSessionRolloutFilesIncrementally } from './codex-session-file-listing'

/**
 * One Codex home's rollout of a thread: the plain form, else the one Codex compressed. The legacy
 * shared home keeps copies of rollouts that live elsewhere, so only a plain copy counts there.
 */
export async function findCodexStoreRollout(
  sessionsDir: string,
  threadId: string,
  options: { strictErrors?: boolean } = {}
): Promise<string | null> {
  const found = await resolveSessionFilePath('codex', threadId, {
    codexSessionsDirs: [sessionsDir],
    strictErrors: options.strictErrors,
    includeCompressedCodex: !isLegacySharedCodexHome(dirname(sessionsDir))
  })
  if (!found?.endsWith(COMPRESSED_ROLLOUT_SUFFIX)) {
    return found
  }
  // Codex compresses without checking for hard links, so a home a chat moved out of can hold a
  // frozen `.zst` while the home it moved to keeps appending to the plain form. Only a tie-break,
  // so an unreadable unrelated home never refuses the store's own rollout.
  const plain = await resolveSessionFilePath('codex', threadId, {
    codexSessionsDirs: hostCodexSessionsDirs().filter((dir) => dir !== sessionsDir)
  })
  if (!plain) {
    return found
  }
  return (await preferPlainFromOtherHome(plain, found)) ? null : found
}

/** Reuse the thread scan and check the other homes at most once for newer plain copies. */
export async function indexCodexStoreRollouts(
  home: string,
  missing: ReadonlyMap<string, string | null>,
  assertCurrent: () => void
): Promise<Map<string, string>> {
  const sessions = join(home, 'sessions')
  const result = new Map<string, string>()
  const compressed = new Map<string, string>()
  for (const [segment, path] of missing) {
    assertCurrent()
    if (!path) {
      // Ambiguous names and an absent base rollout still need the resolver's ordered lookup.
      const found = await findCodexStoreRollout(sessions, segment, { strictErrors: true })
      if (found) {
        result.set(segment, found)
      }
      continue
    }
    const source = isLegacySharedCodexHome(home) ? path : await preferPlainRolloutTwin(path)
    if (!source.endsWith(COMPRESSED_ROLLOUT_SUFFIX)) {
      result.set(segment, source)
    } else if (!isLegacySharedCodexHome(home)) {
      result.set(segment, source)
      compressed.set(segment, source)
    }
  }
  if (!compressed.size) {
    return result
  }
  for (const root of hostCodexSessionsDirs()) {
    if (root === sessions) {
      continue
    }
    for await (const path of listCodexSessionRolloutFilesIncrementally(root, {
      batchSize: 256,
      yieldMs: 0
    })) {
      assertCurrent()
      if (!path.endsWith('.jsonl')) {
        continue
      }
      const segment = parseCodexRolloutThreadId(path)?.segmentId
      if (!segment) {
        continue
      }
      const stale = compressed.get(segment)
      if (!stale) {
        continue
      }
      if (await preferPlainFromOtherHome(path, stale)) {
        result.set(segment, path)
      }
      compressed.delete(segment)
      if (!compressed.size) {
        return result
      }
    }
  }
  return result
}

async function preferPlainFromOtherHome(plain: string, compressed: string): Promise<boolean> {
  const [plainStats, compressedStats] = await Promise.all(
    [plain, compressed].map((path) => stat(path, { bigint: true }).catch(() => null))
  )
  return !!plainStats && !!compressedStats && plainWins(plainStats, compressedStats)
}
