import { open, stat } from 'node:fs/promises'
import { CONNECTOR_SOURCE_NAMES } from '../../shared/connectors/external-conversation-link'
import { redactPostText } from '../../shared/connectors/connector-post-redaction'
import {
  detectImageFileSignature,
  IMAGE_SIGNATURE_BYTES,
  type ImageFileSignature
} from '../../shared/file-content/image-file-signature'
import { localTextOnlyRefusal } from '../runtime/rpc/methods/connector-act-error'
import type { LocalConnectorSource } from './admission'

export type OutboundFileItem = {
  readonly path: string
  readonly name: string
  readonly isImage: boolean
  readonly imageMimeType?: ImageFileSignature['mimeType']
}
export type OutboundFileRefusalReason =
  | 'too_large'
  | 'chat_blocks_files'
  | 'permission'
  | 'rejected'
  | 'unreachable'
  | 'unknown_outcome'
export type OutboundFileSendResult = {
  readonly sent: number
  readonly failed?: OutboundFileRefusalReason
}

const MB = 1024 * 1024
const LOCAL_FILE_OUT_LIMITS: Record<
  LocalConnectorSource,
  { maxBytes: number; maxImageBytes: number }
> = {
  lark: { maxBytes: 30 * MB, maxImageBytes: 10 * MB },
  telegram: { maxBytes: 50 * MB, maxImageBytes: 10 * MB },
  imessage: { maxBytes: 50 * MB, maxImageBytes: 50 * MB }
}

async function sniffImageMime(filePath: string): Promise<ImageFileSignature['mimeType'] | null> {
  const fh = await open(filePath, 'r')
  try {
    const head = Buffer.alloc(IMAGE_SIGNATURE_BYTES)
    const { bytesRead } = await fh.read(head, 0, IMAGE_SIGNATURE_BYTES, 0)
    return detectImageFileSignature(head.subarray(0, bytesRead))?.mimeType ?? null
  } finally {
    await fh.close()
  }
}

/** Validates one local file against the connector's size limits and sniffs image headers. */
export async function prepareLocalOutboundFile(
  source: LocalConnectorSource,
  file: { path: string; name: string }
): Promise<
  | { ok: true; item: OutboundFileItem }
  | { ok: false; refusal: 'invalid_args' | 'too_large'; message: string }
> {
  const limits = LOCAL_FILE_OUT_LIMITS[source]
  if (!limits) {
    return { ok: false, refusal: 'invalid_args', message: localTextOnlyRefusal(source).message }
  }
  const info = await stat(file.path).catch(() => null)
  const problem: [refusal: 'invalid_args' | 'too_large', detail: string] | null = !info
    ? ['invalid_args', 'file not found']
    : !info.isFile()
      ? ['invalid_args', 'not a regular file']
      : info.size === 0
        ? ['invalid_args', 'the file is empty']
        : info.size > limits.maxBytes
          ? [
              'too_large',
              `too large (${(info.size / MB).toFixed(1)} MB); ${CONNECTOR_SOURCE_NAMES[source]} accepts files up to ${limits.maxBytes / MB} MB`
            ]
          : null
  if (problem) {
    return { ok: false, refusal: problem[0], message: `Can't send ${file.name}: ${problem[1]}.` }
  }
  const imageMime = info!.size <= limits.maxImageBytes ? await sniffImageMime(file.path) : null
  return {
    ok: true,
    item: {
      path: file.path,
      name: redactPostText(file.name),
      isImage: imageMime !== null,
      ...(imageMime ? { imageMimeType: imageMime } : {})
    }
  }
}

/** Drains queued replies, then delivers outbound files sequentially with optional image->file fallback. */
export async function deliverOutboundFiles(input: {
  files: readonly OutboundFileItem[]
  drainReplies: () => Promise<void>
  isCurrent: () => boolean
  tryImage: (file: OutboundFileItem) => boolean
  shouldFallback: (reason: OutboundFileRefusalReason) => boolean
  sendFile: (
    file: OutboundFileItem,
    index: number,
    asImage: boolean
  ) => Promise<OutboundFileRefusalReason | null>
}): Promise<OutboundFileSendResult> {
  await input.drainReplies()
  for (const [index, file] of input.files.entries()) {
    if (!input.isCurrent()) {
      return { sent: index, failed: 'unreachable' }
    }
    const asImage = input.tryImage(file)
    let reason = await input.sendFile(file, index, asImage)
    if (asImage && reason && input.shouldFallback(reason)) {
      reason = await input.sendFile(file, index, false)
    }
    if (reason) {
      return { sent: index, failed: reason }
    }
  }
  return { sent: input.files.length }
}
