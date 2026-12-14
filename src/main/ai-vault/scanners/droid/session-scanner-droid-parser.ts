import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type {
  FileWithMtime,
  ResumableSessionParseState,
  SessionAccumulator
} from '../../session-scanner-types'
import type { TranscriptMessageSink } from '../../transcripts/session-transcript-consumers'
import {
  filenameSessionResumeState,
  updateTimeline
} from '../../parsing/session-scanner-accumulator'
import { addSessionContent } from '../../parsing/session-scanner-messages'
import { asRecord } from '../../parsing/session-record-fields'
import {
  extractMessageText,
  normalizeTitleText
} from '../../parsing/session-scanner-text-normalization'
import { extractString } from '../../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../parsing/session-json-object'

import { foldSessionTranscriptFile } from '../../parsing/session-transcript-file-fold'

export async function parseDroidSessionFile(
  file: FileWithMtime,
  platform: NodeJS.Platform = process.platform,
  messages?: TranscriptMessageSink
): Promise<AiVaultSession | null> {
  return foldSessionTranscriptFile(
    file.path,
    platform,
    () => createDroidSessionResumeState(file, messages),
    { closeInput: true }
  )
}

function consumeDroidRecordLine(accumulator: SessionAccumulator, line: string): void {
  const record = parseJsonObject(line)
  if (!record) {
    return
  }
  updateTimeline(accumulator, record.timestamp)
  if (record.type === 'session_start') {
    accumulator.sessionId = extractString(record.id) ?? accumulator.sessionId
    accumulator.title = normalizeTitleText(extractString(record.title) ?? '')
    accumulator.cwd = extractString(record.cwd) ?? accumulator.cwd
    return
  }
  const streamSessionId = extractString(record.session_id) ?? extractString(record.sessionId)
  if (streamSessionId) {
    accumulator.sessionId = streamSessionId
  }
  // Model and token usage come from the settings sidecar (session-scanner-droid-settings.ts).
  if (record.type === 'message') {
    consumeDroidMessage(accumulator, record)
  }
}

export function createDroidSessionResumeState(
  file: FileWithMtime,
  messages?: TranscriptMessageSink
): ResumableSessionParseState {
  return filenameSessionResumeState('droid', file, consumeDroidRecordLine, messages)
}

function consumeDroidMessage(
  accumulator: SessionAccumulator,
  record: Record<string, unknown>
): void {
  const role = extractString(record.role) ?? extractString(asRecord(record.message)?.role)
  if (role !== 'user' && role !== 'assistant') {
    return
  }
  accumulator.messageCount++
  if (role === 'user') {
    accumulator.title ??=
      normalizeTitleText(extractString(record.text) ?? '') ||
      extractMessageText(asRecord(record.message))
  }
  addSessionContent(
    accumulator,
    role,
    extractString(record.text) ?? asRecord(record.message)?.content,
    record.timestamp
  )
}
