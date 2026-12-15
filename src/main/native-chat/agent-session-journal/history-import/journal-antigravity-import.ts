import { parseJsonObject } from '../../../ai-vault/parsing/session-json-object'
import { antigravityConversationIdFromTranscriptPath } from '../../../ai-vault/scanners/antigravity/session-scanner-antigravity-paths'
import { createAntigravityImportCollector } from '../../../antigravity/antigravity-imported-turn-record'
import {
  decodeAntigravityTranscriptRecord,
  isAntigravitySystemMessageRecord
} from '../../transcript-decoding/transcript-line-decoders-antigravity'
import type { JournalPayloadLimits } from '../item-lifecycle/journal-payload-bounds'
import { readLegacyImportTranscript } from './journal-legacy-transcript-stream'
import type { RecordIdImportResult } from './journal-record-id-import'
import { replacementItem } from './journal-replacement-items'

/** An agy conversation's newest words from its transcript; agy step indexes are stable, so they
 *  are the journal's record ids. The transcript lives under the conversation's own folder, so
 *  that folder must name the conversation being adopted. */
export async function prepareAntigravityImport(
  sessionId: string,
  options: { filePath?: string; signal?: AbortSignal },
  limits: JournalPayloadLimits,
  retainedBytes: number
): Promise<RecordIdImportResult> {
  if (!options.filePath) {
    return { ok: false, error: `No transcript found for antigravity session ${sessionId}` }
  }
  if (antigravityConversationIdFromTranscriptPath(options.filePath) !== sessionId) {
    return {
      ok: false,
      error: 'The saved conversation does not match the requested provider identity.'
    }
  }
  try {
    const collector = createAntigravityImportCollector(sessionId, retainedBytes)
    let decoded = 0
    const { consumedBytes } = await readLegacyImportTranscript(
      { filePath: options.filePath, codex: false },
      (line) => {
        options.signal?.throwIfAborted()
        const record = parseJsonObject(line)
        if (!record) {
          return null
        }
        if (isAntigravitySystemMessageRecord(record)) {
          collector.recordSystemMessage()
          return null
        }
        const entry = decodeAntigravityTranscriptRecord(record)
        if (!entry) {
          return null
        }
        decoded++
        collector.recordItem(
          replacementItem(
            entry.message,
            {
              provider: 'legacy',
              agent: 'antigravity',
              sessionId,
              recordId: entry.recordId
            },
            limits
          )
        )
        return null
      }
    )
    return {
      ok: true,
      items: collector.items(),
      sourceEmpty: consumedBytes === 0 || decoded === 0
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      cause: error
    }
  }
}
