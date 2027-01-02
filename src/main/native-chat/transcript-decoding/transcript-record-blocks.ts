import type {
  NativeChatBlock,
  NativeChatImageRefBlock,
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../shared/native-chat/native-chat-types'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import { extractString } from '../../../shared/text/trimmed-string'
import {
  isClaudeToolUseContent,
  isClaudeToolResultContent,
  claudeToolResultText,
  claudeToolResultFailed
} from '../../../shared/agent-hook-listener/providers/claude/transcripts/claude-tool-content'

export function transcriptMessage(
  id: string,
  role: NativeChatMessage['role'],
  content: string | NativeChatBlock[],
  timestamp: number | null
): NativeChatMessage {
  const blocks: NativeChatBlock[] =
    typeof content === 'string' ? [{ type: 'text', text: content }] : content
  return { id, role, blocks, timestamp, source: 'transcript' }
}

export function transcriptRecord(
  id: string,
  role: NativeChatMessage['role'],
  content: string | NativeChatBlock[],
  timestamp: number | null,
  model?: string | null
): { recordId: string; message: NativeChatMessage } {
  const message = transcriptMessage(id, role, content, timestamp)
  if (model) {
    message.model = model
  }
  return { recordId: id, message }
}

/** Content whitespace is meaningful to Markdown and copied tool output. */
function contentString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Keeps a text block's first-line indent; its edge blank lines would land in copied text. */
function blockText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const lead = value.length - value.trimStart().length
  if (lead === value.length) {
    return null
  }
  return (lead ? value.slice(value.lastIndexOf('\n', lead) + 1) : value).trimEnd()
}

export function toolResultOutput(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (!Array.isArray(value)) {
    const record = asRecord(value)
    if (record) {
      const text = contentString(record.text) ?? contentString(record.content)
      if (text) {
        return text
      }
    }
    return value === undefined || value === null ? '' : JSON.stringify(value)
  }
  const parts: string[] = []
  for (const item of value) {
    if (typeof item === 'string') {
      parts.push(item)
      continue
    }
    const record = asRecord(item)
    const text = contentString(record?.text) ?? contentString(record?.content)
    if (text) {
      parts.push(text)
    }
  }
  // A part's own final newline already separates it from the next.
  return parts.map((part, i) => (i && !parts[i - 1].endsWith('\n') ? `\n${part}` : part)).join('')
}

export function transcriptContentBlocks(
  content: unknown,
  decode: (item: unknown) => NativeChatBlock | null
): NativeChatBlock[] {
  if (typeof content === 'string') {
    return content.trim() ? [{ type: 'text', text: content }] : []
  }
  const blocks: NativeChatBlock[] = []
  if (Array.isArray(content)) {
    for (const item of content) {
      const block = decode(item)
      if (block) {
        blocks.push(block)
      }
    }
  }
  return blocks
}

export function claudeContentBlocks(content: unknown): NativeChatBlock[] {
  return transcriptContentBlocks(content, claudeContentBlock)
}

function claudeContentBlock(item: unknown): NativeChatBlock | null {
  if (typeof item === 'string') {
    return item.trim() ? { type: 'text', text: item } : null
  }
  const record = asRecord(item)
  if (!record) {
    return null
  }
  switch (record.type) {
    case 'text': {
      const text = blockText(record.text)
      return text ? { type: 'text', text } : null
    }
    case 'thinking': {
      // Reasoning uses text blocks; message role carries its classification.
      const text = blockText(record.thinking) ?? blockText(record.text)
      return text ? { type: 'text', text } : null
    }
    case 'tool_use':
      return toolCallBlock(record.name, record.input, record.id)
    case 'tool_result':
      return toolResultBlock(
        record.content,
        extractString(record.tool_use_id),
        record.is_error === true
      )
    case 'image':
      return imageRefBlock(record)
    default: {
      if (isClaudeToolUseContent(record)) {
        return {
          type: 'tool-call',
          name: String(record.name),
          input: record.input,
          callId: String(record.id)
        }
      }
      if (isClaudeToolResultContent(record)) {
        return {
          type: 'tool-result',
          callId: String(record.tool_use_id),
          output: claudeToolResultText(record.content),
          ...(claudeToolResultFailed(record) ? { isError: true } : {})
        }
      }
      return null
    }
  }
}

export function toolCallBlock(name: unknown, input: unknown, id: unknown): NativeChatToolCallBlock {
  const callId = extractString(id)
  return {
    type: 'tool-call',
    name: extractString(name) ?? 'tool',
    input,
    ...(callId ? { callId } : {})
  }
}

export function toolResultBlock(
  content: unknown,
  callId: string | null,
  isError: boolean
): NativeChatToolResultBlock {
  return {
    type: 'tool-result',
    output: toolResultOutput(content),
    ...(callId ? { callId } : {}),
    ...(isError ? { isError: true } : {})
  }
}

function imageRefBlock(record: Record<string, unknown>): NativeChatImageRefBlock | null {
  const source = asRecord(record.source)
  const url = extractString(source?.url) ?? extractString(record.url)
  const path = extractString(record.path)
  const alt = extractString(record.alt) ?? undefined
  if (!url && !path) {
    return null
  }
  return {
    type: 'image-ref',
    ...(path ? { path } : {}),
    ...(url ? { url } : {}),
    ...(alt ? { alt } : {})
  }
}
