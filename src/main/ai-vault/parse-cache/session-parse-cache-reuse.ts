import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import {
  throwIfAiVaultScanCancelled,
  waitForAiVaultScan
} from '../scan-lifecycle/ai-vault-scan-cancellation'
import type { SessionFileCandidate } from '../session-scanner-types'
import { countSubagentTranscripts } from '../scanners/claude/session-scanner-subagent-transcripts'
import { countOmpSubagentTranscripts } from '../scanners/omp/session-scanner-omp-subagent-transcripts'
import { refreshCachedCodexTitle } from '../scanners/codex/session-scanner-codex-cached-title'
import { isMioJournalSessionPath } from '../../../shared/ai-vault/session-display/mio-journal-session-path'
import {
  storeSessionParseCacheEntry,
  type SessionParseCacheEntry
} from './session-parse-cache-store'
import type { SessionParseStats } from './session-scanner-parse-cache'

export async function reuseCachedSession(
  candidate: SessionFileCandidate,
  key: string,
  entry: SessionParseCacheEntry,
  stats?: SessionParseStats,
  signal?: AbortSignal
): Promise<AiVaultSession | null> {
  if (stats) {
    stats.reused++
  }
  let session = entry.session
  const isJournal = isMioJournalSessionPath(candidate.file.path)
  // Zero-turn parents may never change again; recount late subagent transcripts outside the cached file signature.
  if (session && session.messageCount === 0 && !isJournal) {
    const subagentTranscriptCount =
      session.agent === 'claude'
        ? await countSubagentTranscripts(candidate.file.path, signal)
        : session.agent === 'omp'
          ? await countOmpSubagentTranscripts(candidate.file.path, signal)
          : null
    if (
      subagentTranscriptCount !== null &&
      subagentTranscriptCount !== session.subagentTranscriptCount
    ) {
      session = { ...session, subagentTranscriptCount }
    }
  }
  // Index titles can change independently of the transcript signature.
  if (session && candidate.agent === 'codex' && !isJournal) {
    session = await waitForAiVaultScan(refreshCachedCodexTitle(candidate, session), signal)
  }
  throwIfAiVaultScanCancelled(signal)
  storeSessionParseCacheEntry(key, { ...entry, session })
  return session
}
