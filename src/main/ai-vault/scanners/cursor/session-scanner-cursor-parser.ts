import type { SessionAccumulator } from '../../session-scanner-types'
import {
  filenameSessionStateFactory,
  updateTimeline
} from '../../parsing/session-scanner-accumulator'
import { addSessionContent } from '../../parsing/session-scanner-messages'
import { asRecord } from '../../parsing/session-record-fields'
import { extractContentText } from '../../parsing/session-scanner-text-normalization'
import { stripGrokUserQueryEnvelope } from '../grok/session-scanner-grok-user-text'
import { extractString } from '../../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../parsing/session-json-object'

import { sessionFileParser } from '../../parsing/session-transcript-file-fold'

export const createCursorSessionResumeState = filenameSessionStateFactory(
  'cursor',
  consumeCursorRecordLine
)
export const parseCursorSessionFile = sessionFileParser(createCursorSessionResumeState)

function consumeCursorRecordLine(accumulator: SessionAccumulator, line: string): void {
  const record = parseJsonObject(line)
  if (!record) {
    return
  }
  updateTimeline(accumulator, extractString(record.timestamp))
  const role = extractString(record.role)
  if (role === 'user' || role === 'assistant') {
    accumulator.messageCount++
    const rawContent = asRecord(record.message)?.content ?? record.content
    const content = role === 'user' ? unwrapCursorUserContent(rawContent) : rawContent
    if (role === 'user') {
      accumulator.title ??= extractContentText(content)
    }
    addSessionContent(accumulator, role, content, record.timestamp)
  }
}

function stripLeadingTimestampTag(text: string): string {
  const trimmed = text.trimStart()
  const match = /^<timestamp>[\s\S]*?<\/timestamp>\s*/i.exec(trimmed)
  return match ? trimmed.slice(match[0].length) : text
}

function unwrapCursorUserText(text: string): string {
  return stripLeadingTimestampTag(stripGrokUserQueryEnvelope(text))
}

function unwrapCursorUserContent(content: unknown): unknown {
  if (typeof content === 'string') {
    return unwrapCursorUserText(content)
  }
  if (!Array.isArray(content)) {
    return content
  }
  return content.map((item) => {
    if (typeof item === 'string') {
      return unwrapCursorUserText(item)
    }
    const record = asRecord(item)
    if (!record) {
      return item
    }
    if (typeof record.text === 'string') {
      return { ...record, text: unwrapCursorUserText(record.text) }
    }
    if (typeof record.content === 'string') {
      return { ...record, content: unwrapCursorUserText(record.content) }
    }
    return item
  })
}
