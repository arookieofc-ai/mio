import { open } from 'node:fs/promises'
import {
  COMPRESSED_ROLLOUT_SUFFIX,
  rolloutTwinPath
} from '../rollouts/codex-rollout-compressed-twin'
import { asRecord } from '../../../ai-vault/parsing/session-record-fields'
import { parseJsonObject } from '../../../ai-vault/parsing/session-json-object'
import { extractString } from '../../../../shared/text/trimmed-string'
import { isDefinitiveAbsence } from '../../../../shared/errors/definitive-filesystem-absence'
import { readCodexRolloutBytes } from '../../../native-chat/transcript-history/codex/codex-rollout-history-stream'
import { splitTranscriptStreamLines } from '../../../native-chat/transcript-streaming/transcript-stream-lines'

const SESSION_META_MAX_BYTES = 16 * 1024 * 1024
const HEAD_BYTES = 64 * 1024

export type RolloutHistoryMode = 'legacy' | 'paginated' | null

export type RolloutHeader =
  | {
      kind: 'settled'
      base: string | null
      attachedTo: string | null
      historyMode: RolloutHistoryMode
      cwd?: string | null
    }
  | { kind: 'unfinished' }
  | { kind: 'error' }

const REQUIRED_META_FIELDS = ['session_id', 'id', 'timestamp', 'cwd', 'originator', 'cli_version']

class RolloutHeaderScan {
  private completeLines = false
  private trailingComplete = true
  private fallbackMode: RolloutHistoryMode = null
  private fallbackCwd: string | null = null

  readLine(line: string, terminated: boolean): RolloutHeader | undefined {
    const trimmed = line.trim()
    this.completeLines ||= terminated
    this.trailingComplete = terminated || !trimmed
    const record = parseJsonObject(trimmed)
    const payload = asRecord(record?.payload)
    if (!payload) {
      return undefined
    }
    if (record?.type === 'response_item' && typeof payload.type === 'string') {
      return {
        kind: 'settled',
        base: null,
        attachedTo: null,
        historyMode: null,
        cwd: this.fallbackCwd
      }
    }
    if (record?.type !== 'session_meta') {
      return undefined
    }

    const base = extractString(asRecord(payload.history_base)?.thread_id)?.toLowerCase() ?? null
    const attachedTo =
      payload.attached_thread === true
        ? (extractString(payload.forked_from_id)?.toLowerCase() ?? null)
        : null
    const mode = payload.history_mode
    const historyMode = mode === 'legacy' || mode === 'paginated' ? mode : null
    const cwd = typeof payload.cwd === 'string' ? payload.cwd : null
    if (
      base ||
      attachedTo ||
      REQUIRED_META_FIELDS.every((field) => typeof payload[field] === 'string')
    ) {
      return { kind: 'settled', base, attachedTo, historyMode, cwd: cwd ?? this.fallbackCwd }
    }
    // Only a complete file can settle on the mode from partial metadata.
    this.fallbackMode ??= historyMode
    this.fallbackCwd ??= cwd
    return undefined
  }

  finish(): RolloutHeader {
    return this.completeLines && this.trailingComplete
      ? {
          kind: 'settled',
          base: null,
          attachedTo: null,
          historyMode: this.fallbackMode,
          cwd: this.fallbackCwd
        }
      : { kind: 'unfinished' }
  }
}

async function streamRolloutHeader(path: string): Promise<RolloutHeader> {
  const scan = new RolloutHeaderScan()
  for await (const { line, terminated } of splitTranscriptStreamLines(
    readCodexRolloutBytes(path),
    SESSION_META_MAX_BYTES
  )) {
    const header = scan.readLine(line, terminated)
    if (header) {
      return header
    }
  }
  return scan.finish()
}

async function readOnce(path: string): Promise<RolloutHeader> {
  if (!path.endsWith(COMPRESSED_ROLLOUT_SUFFIX)) {
    const handle = await open(path, 'r')
    const head = Buffer.allocUnsafe(HEAD_BYTES)
    const { bytesRead } = await handle.read(head, 0, HEAD_BYTES, 0).finally(() => handle.close())
    const text = head.subarray(0, bytesRead).toString('utf8')
    const lines = text.split('\n')
    const readWholeFile = bytesRead < HEAD_BYTES
    const checkCount = readWholeFile ? lines.length : lines.length - 1
    const scan = new RolloutHeaderScan()
    for (let i = 0; i < checkCount; i++) {
      const header = scan.readLine(lines[i], i < lines.length - 1)
      if (header) {
        return header
      }
    }
    if (readWholeFile) {
      return scan.finish()
    }
  }
  return streamRolloutHeader(path)
}

/**
 * Reads `history_base`, `attached_thread` parent, and `history_mode` from a rollout header.
 * Falls back immediately to the `.jsonl`/`.jsonl.zst` sibling on `ENOENT` (zero sleep).
 * Empty, partial, or vanished files return `{ kind: 'unfinished' }`; OS/decode read errors
 * (`EIO`, `EACCES`, corrupt zstd) return `{ kind: 'error' }` so callers mark scans incomplete.
 */
export async function readRolloutHeader(
  path: string,
  signal?: AbortSignal
): Promise<RolloutHeader> {
  signal?.throwIfAborted()
  const sibling = rolloutTwinPath(path)
  for (const candidate of [path, sibling]) {
    try {
      return await readOnce(candidate)
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw error
      }
      if (!isDefinitiveAbsence(error)) {
        return { kind: 'error' }
      }
    }
  }
  return { kind: 'unfinished' }
}
