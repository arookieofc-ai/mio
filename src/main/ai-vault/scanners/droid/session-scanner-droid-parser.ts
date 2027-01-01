import type { SessionAccumulator } from '../../session-scanner-types'
import {
  filenameSessionStateFactory,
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

import { sessionFileParser } from '../../parsing/session-transcript-file-fold'

export const createDroidSessionResumeState = filenameSessionStateFactory(
  'droid',
  consumeDroidRecordLine
)
export const parseDroidSessionFile = sessionFileParser(createDroidSessionResumeState, {
  closeInput: true
})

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
