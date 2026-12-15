import { createHash } from 'node:crypto'
import type {
  NativeChatBlock,
  NativeChatRole
} from '../../../../shared/native-chat/native-chat-types'
import { boundSubagentEntryId } from '../../subagent-entry-id-bounds'
import {
  clampUtf8TextPrefix,
  clampUtf8TextTail,
  isUtf8ByteLengthWithinLimit
} from '../../../../shared/text/utf8-byte-limits'
import type {
  AgentJournalBoundedPayload,
  AgentJournalItemBody
} from '../../../../shared/agent-session/journal/agent-session-journal-types'

const MAX_LEGACY_IMPORT_SUBAGENTS = 64

export type JournalPayloadLimits = {
  inlineHeadBytes: number
}

// Running revisions retain previews; completed content remains whole.
export const JOURNAL_RUNNING_PREVIEW_LIMITS: JournalPayloadLimits = {
  inlineHeadBytes: 16 * 1024
}

// Unmodeled provider traffic keeps bounded disclosure, not canonical conversation content.
export const PROVIDER_FRAME_PAYLOAD_LIMITS: JournalPayloadLimits = { inlineHeadBytes: 16 * 1024 }

// Approve once replays a denial's whole review. A row holds its frame at most 3x over (text plus escaped
// frame), so 512 KiB keeps it inside the desktop history per-row budget (~1.9 MiB).
export const CODEX_AUTO_REVIEW_DENIAL_FRAME_LIMITS: JournalPayloadLimits = {
  inlineHeadBytes: 512 * 1024
}

// Provider errors are untrusted bulk attached to every submission listing (#20654).
export const JOURNAL_DISPATCH_REASON_LIMITS: JournalPayloadLimits = { inlineHeadBytes: 16 * 1024 }

/** Inline markers prevent plain-string blocks from presenting clipped content as complete. */
export function journalTruncationMarker(byteLength: number, digest: string): string {
  return `\n[Mio: output truncated — ${byteLength} bytes total, digest ${digest.slice(0, 12)}]`
}

export function digestPayload(payload: string): string {
  return createHash('sha256').update(payload, 'utf8').digest('hex')
}

export function journalPayload(payload: string): AgentJournalBoundedPayload {
  return {
    head: payload,
    byteLength: Buffer.byteLength(payload, 'utf8'),
    digest: digestPayload(payload),
    truncated: false
  }
}

export function journalToolPayload(payload: string, running: boolean): AgentJournalBoundedPayload {
  return running ? boundPayload(payload, JOURNAL_RUNNING_PREVIEW_LIMITS) : journalPayload(payload)
}

/** Import-only tool results have no saved row to borrow, so catch-up keeps this bounded copy. */
export const JOURNAL_TOOL_OUTPUT_CAP_BYTES = 64 * 1024

/** The cut copy of a finished tool output: its first and last bytes around a truncation marker. */
export function capToolOutputText(
  text: string,
  byteLength = Buffer.byteLength(text, 'utf8')
): string {
  if (isUtf8ByteLengthWithinLimit(text, JOURNAL_TOOL_OUTPUT_CAP_BYTES)) {
    return text
  }
  const marker = journalTruncationMarker(byteLength, digestPayload(text))
  const half = Math.floor((JOURNAL_TOOL_OUTPUT_CAP_BYTES - Buffer.byteLength(marker, 'utf8')) / 2)
  return `${clampUtf8TextPrefix(text, half)}${marker}${clampUtf8TextTail(text, half).text}`
}

/** Pre-caps a finished tool output while preserving the original byteLength and digest. */
export function capToolOutputPayload(text: string): AgentJournalBoundedPayload {
  const byteLength = Buffer.byteLength(text, 'utf8')
  const digest = digestPayload(text)
  if (byteLength <= JOURNAL_TOOL_OUTPUT_CAP_BYTES) {
    return { head: text, byteLength, digest, truncated: false }
  }
  return {
    head: capToolOutputText(text, byteLength),
    byteLength,
    digest,
    truncated: true
  }
}

/** Growing calls are re-saved on every revision, so the journal keeps whole output only on the closing one. */
export function boundRunningToolOutput(body: AgentJournalItemBody): AgentJournalItemBody {
  if (body.kind !== 'tool-call' || body.state !== 'running' || !body.output) {
    return body
  }
  const { output } = body
  const limit = JOURNAL_RUNNING_PREVIEW_LIMITS.inlineHeadBytes
  return output.truncated || output.byteLength <= limit
    ? body
    : { ...body, output: { ...output, head: utf8Head(output.head, limit), truncated: true } }
}

/** Digest/byteLength describe the original, even when only its head is retained. */
export function boundPayload(
  payload: string,
  limits: JournalPayloadLimits
): AgentJournalBoundedPayload {
  const byteLength = Buffer.byteLength(payload, 'utf8')
  const digest = digestPayload(payload)
  if (byteLength <= limits.inlineHeadBytes) {
    return { head: payload, byteLength, digest, truncated: false }
  }
  return { head: utf8Head(payload, limits.inlineHeadBytes), byteLength, digest, truncated: true }
}

/** Encode only the bounded head without splitting UTF-8 characters. */
export function utf8Head(text: string, maxBytes: number): string {
  const boundedBuffer =
    Number.isSafeInteger(maxBytes) && maxBytes >= 0 ? Buffer.allocUnsafe(maxBytes) : null
  return boundedBuffer
    ? boundedBuffer.toString('utf8', 0, boundedBuffer.write(text, 0, boundedBuffer.length, 'utf8'))
    : clipUtf8(Buffer.from(text, 'utf8'), maxBytes)
}

export function boundInlineText(
  payload: string,
  limits: JournalPayloadLimits
): { text: string; bounded: AgentJournalBoundedPayload } {
  const bounded = boundPayload(payload, limits)
  if (!bounded.truncated) {
    return { text: payload, bounded }
  }
  return {
    text: bounded.head + journalTruncationMarker(bounded.byteLength, bounded.digest),
    bounded
  }
}

export function boundToolInput(input: unknown, limits: JournalPayloadLimits): unknown {
  let encoded: string
  try {
    encoded = JSON.stringify(input) ?? 'null'
  } catch {
    return {
      truncated: true,
      byteLength: 0,
      digest: digestPayload(''),
      head: '[unserializable input]'
    }
  }
  const bounded = boundPayload(encoded, limits)
  return bounded.truncated
    ? {
        truncated: true,
        byteLength: bounded.byteLength,
        digest: bounded.digest,
        head: bounded.head
      }
    : input
}

function clipUtf8(buffer: Buffer, maxBytes: number): string {
  let end = maxBytes
  // Backtrack over continuation bytes to avoid splitting a UTF-8 code point.
  while (end > 0 && (buffer[end] & 0b1100_0000) === 0b1000_0000) {
    end -= 1
  }
  return buffer.subarray(0, end).toString('utf8')
}

/** Bound bulk-bearing blocks on import while keeping assistant prose whole. */
export function boundLegacyImportBlock(
  block: NativeChatBlock,
  limits: JournalPayloadLimits,
  role: NativeChatRole
): NativeChatBlock {
  if (block.type === 'text') {
    if (role === 'assistant') {
      return block
    }
    return { ...block, text: boundInlineText(block.text, limits).text }
  }
  if (block.type === 'tool-result') {
    return { ...block, output: boundInlineText(block.output, limits).text }
  }
  if (block.type === 'tool-call') {
    return { ...block, input: boundToolInput(block.input, limits) }
  }
  if (block.type === 'subagent-group') {
    return {
      ...block,
      agents: block.agents.slice(0, MAX_LEGACY_IMPORT_SUBAGENTS).map((agent) => ({
        ...agent,
        // Digest-based roster IDs keep children with shared prefixes distinct.
        id: boundSubagentEntryId(agent.id),
        label: boundInlineText(agent.label, limits).text
      }))
    }
  }
  return block
}

export function boundLegacyImportBody(
  body: AgentJournalItemBody,
  limits: JournalPayloadLimits
): AgentJournalItemBody {
  if (body.kind === 'message') {
    return {
      ...body,
      blocks: body.blocks.map((block) => boundLegacyImportBlock(block, limits, body.role))
    }
  }
  if (body.kind === 'tool-call') {
    return {
      ...body,
      input: boundToolInput(body.input, limits),
      ...(body.output ? { output: boundPayload(body.output.head, limits) } : {})
    }
  }
  if (body.kind === 'diff') {
    return { ...body, patch: boundPayload(body.patch.head, limits) }
  }
  return body
}
