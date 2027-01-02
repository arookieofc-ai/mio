import { createInterface } from 'node:readline'
import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { openTranscriptReadStream } from '../../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import { WslTranscriptFsError } from '../../native-chat/transcript-filesystem/wsl-transcript-fs-error'
import type { FileWithMtime, ResumableSessionParseState } from '../session-scanner-types'
import type { TranscriptMessageSink } from '../transcripts/session-transcript-consumers'
import {
  throwIfAiVaultScanCancelled,
  waitForAiVaultScan
} from '../scan-lifecycle/ai-vault-scan-cancellation'
import { parseJsonObject } from './session-json-object'

function openSessionTranscriptLines(path: string, signal?: AbortSignal) {
  const input = openTranscriptReadStream(path, { encoding: 'utf-8' }, 'scan', signal)
  const lines = createInterface({ input, crlfDelay: Infinity })
  return {
    lines,
    close() {
      // readline.close() leaves its input open after parse failures.
      lines.close()
      input.destroy()
    }
  }
}

export function sessionFileParser(
  createState: (
    file: FileWithMtime,
    messages?: TranscriptMessageSink
  ) => ResumableSessionParseState,
  options?: { closeInput: true }
) {
  return async (
    file: FileWithMtime,
    platform: NodeJS.Platform = process.platform,
    messages?: TranscriptMessageSink
  ): Promise<AiVaultSession | null> =>
    foldSessionTranscriptFile(file.path, platform, () => createState(file, messages), options)
}

export async function foldSessionTranscriptFile(
  path: string,
  platform: NodeJS.Platform,
  createState: () => ResumableSessionParseState,
  options?: { closeInput: true }
): Promise<AiVaultSession | null> {
  const { lines, close } = openSessionTranscriptLines(path)
  try {
    const state = createState()
    for await (const line of lines) {
      state.consumeLine(line)
    }
    return await state.finalize(platform)
  } finally {
    if (options?.closeInput) {
      close()
    }
  }
}

export function rethrowSessionSourceRefusal(error: unknown, signal?: AbortSignal): void {
  throwIfAiVaultScanCancelled(signal)
  if (
    error instanceof WslTranscriptFsError ||
    (error instanceof Error && error.name === 'AbortError')
  ) {
    throw error
  }
}

export async function consumeAvailableSessionRecords(
  path: string,
  messages: TranscriptMessageSink,
  consume: (record: Record<string, unknown>) => void,
  signal?: AbortSignal
): Promise<void> {
  const { lines, close } = openSessionTranscriptLines(path, signal)
  try {
    for await (const line of lines) {
      await waitForAiVaultScan(messages.drain?.() ?? Promise.resolve(), signal)
      const record = parseJsonObject(line)
      if (record) {
        consume(record)
      }
    }
  } catch (error) {
    // Metadata can stand alone; a refused read must remain retryable.
    rethrowSessionSourceRefusal(error, signal)
  } finally {
    close()
  }
}
