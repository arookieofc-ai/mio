import type { MobileFileMedia } from '../media/mobile-file-media'
import { classifyMobileArtifact } from './mobile-artifact-kind'
import { translate, type Translate } from '../../i18n/mobile-i18n'
import { intlLocaleFor } from '../../i18n/ui-intl-locale'
import type { SupportedUiLocale } from '../../../../src/shared/i18n/ui-locale'
import type { RpcFailure } from '../../transport/rpc/rpc-wire-types'
import { isMarkdownPath } from '../explorer/file-tree'
import { isTerminalArtifactGrantError } from '../terminal-artifacts/terminal-artifact-grant-error'

export type MobileFilePreviewTextKind = 'html' | 'markdown' | 'svg' | 'text'

export type MobileFilePreviewResult =
  | { status: 'ready'; kind: 'media'; media: MobileFileMedia }
  | {
      status: 'loading'
      message: string
    }
  | {
      status: 'waiting'
      message: string
      reconnect: true
    }
  | {
      status: 'ready'
      kind: 'image'
      dataUri: string
    }
  | {
      status: 'ready'
      kind: MobileFilePreviewTextKind
      content: string
      truncated: boolean
      byteLength: number
      /** Loaded past the single-read cap, so the phone can show it but not edit it. */
      readOnly?: true
    }
  | {
      status: 'empty'
      kind: MobileFilePreviewTextKind
    }
  | {
      status: 'error'
      message: string
      reconnect: boolean
      unavailable?: true
    }

export function normalizeMobileFilePreviewResult(
  relativePath: string,
  result: unknown
): MobileFilePreviewResult {
  if (classifyMobileArtifact(relativePath) === 'image') {
    return normalizeImagePreviewResult(result)
  }
  return normalizeTextPreviewResult(relativePath, result)
}

// Keep the refusal code because it supplies fallback display copy.
export function previewErrorFromRefusal({
  code,
  message
}: RpcFailure['error']): MobileFilePreviewResult {
  const refusal = code === 'binary_file' || code === 'file_too_large' ? code : message || code
  return previewError(refusal)
}

export function isFileTooLargePreviewRefusal(error: RpcFailure['error']): boolean {
  return error.code === 'file_too_large' || error.message === 'file_too_large'
}

export function terminalArtifactPreviewChangedError(): MobileFilePreviewResult {
  return {
    status: 'error',
    message: translate(
      'files.filePreviewResponse.fileChanged',
      'File changed on desktop. Reload preview before saving'
    ),
    reconnect: false
  }
}

export function previewError(message: string): MobileFilePreviewResult {
  if (message === 'binary_file') {
    return {
      status: 'error',
      message: translate(
        'files.filePreviewResponse.binaryUnavailable',
        'Binary preview unavailable'
      ),
      reconnect: false,
      unavailable: true
    }
  }
  if (message === 'file_too_large') {
    return {
      status: 'error',
      message: translate(
        'files.filePreviewResponse.fileTooLarge',
        'File too large for mobile preview'
      ),
      reconnect: false,
      unavailable: true
    }
  }
  const normalized = message.toLowerCase()
  if (isTerminalArtifactGrantError(normalized)) {
    return {
      status: 'error',
      message: translate(
        'files.filePreviewResponse.reloadBeforeSaving',
        'Reload preview before saving'
      ),
      reconnect: false
    }
  }
  if (
    normalized.includes('remote connection dropped') ||
    normalized.includes('provider unavailable') ||
    normalized.includes('disconnected') ||
    normalized.includes('reconnect the ssh target')
  ) {
    return {
      status: 'error',
      message: translate(
        'files.filePreviewResponse.filesystemUnreachable',
        'Unable to reach the desktop filesystem'
      ),
      reconnect: true
    }
  }
  if (
    normalized.includes('enoent') ||
    normalized.includes('no such file') ||
    normalized.includes('not found') ||
    normalized.includes('does not exist')
  ) {
    return {
      status: 'error',
      message: translate('files.filePreviewResponse.fileNotFound', 'File not found'),
      reconnect: false
    }
  }
  return {
    status: 'error',
    message: translate('files.filePreviewResponse.loadFailed', 'Unable to load preview'),
    reconnect: false
  }
}

export function formatPreviewByteLength(
  byteLength: number,
  t: Translate,
  locale: SupportedUiLocale
): string {
  const intlLocale = intlLocaleFor(locale)
  if (!Number.isFinite(byteLength) || byteLength < 0) {
    return t('files.filePreviewResponse.unknownSize', 'unknown size')
  }
  if (byteLength < 1024) {
    return t('files.filePreviewResponse.bytes', '{{size}} B', {
      size: byteLength.toLocaleString(intlLocale, { useGrouping: false })
    })
  }
  const kilobytes = Math.round(byteLength / 1024)
  if (kilobytes < 1024) {
    return t('files.filePreviewResponse.kilobytes', '{{size}} KB', {
      size: kilobytes.toLocaleString(intlLocale, { useGrouping: false })
    })
  }
  return t('files.filePreviewResponse.megabytes', '{{size}} MB', {
    size: (byteLength / (1024 * 1024)).toLocaleString(intlLocale, {
      useGrouping: false,
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    })
  })
}

// A malformed or empty image reply may be a file mid-write, so unlike a binary refusal it keeps Retry.
function invalidImagePreview(): MobileFilePreviewResult {
  return {
    status: 'error',
    message: translate('files.filePreviewResponse.binaryUnavailable', 'Binary preview unavailable'),
    reconnect: false
  }
}

function normalizeImagePreviewResult(result: unknown): MobileFilePreviewResult {
  if (!result || typeof result !== 'object') {
    return invalidImagePreview()
  }
  const isBinary = 'isBinary' in result ? result.isBinary : undefined
  const isImage = 'isImage' in result ? result.isImage : undefined
  const mimeType = 'mimeType' in result ? result.mimeType : undefined
  const content = 'content' in result ? result.content : undefined
  if (
    isBinary !== true ||
    isImage !== true ||
    typeof mimeType !== 'string' ||
    mimeType.length === 0 ||
    typeof content !== 'string' ||
    content.length === 0
  ) {
    return invalidImagePreview()
  }
  return {
    status: 'ready',
    kind: 'image',
    dataUri: `data:${mimeType};base64,${content}`
  }
}

function normalizeTextPreviewResult(
  relativePath: string,
  result: unknown
): MobileFilePreviewResult {
  if (!result || typeof result !== 'object') {
    return previewError('Unable to load preview')
  }
  const isBinary = 'isBinary' in result ? result.isBinary : undefined
  const content = 'content' in result ? result.content : undefined
  const truncated = 'truncated' in result ? result.truncated : undefined
  const byteLength = 'byteLength' in result ? result.byteLength : undefined
  if (isBinary === true) {
    return previewError('binary_file')
  }
  if (typeof content !== 'string') {
    return previewError('Unable to load preview')
  }
  const kind = textKindForPreviewPath(relativePath)
  if (content.length === 0) {
    return { status: 'empty', kind }
  }
  return {
    status: 'ready',
    kind,
    content,
    truncated: truncated === true,
    byteLength: typeof byteLength === 'number' ? byteLength : content.length
  }
}

function textKindForPreviewPath(relativePath: string): MobileFilePreviewTextKind {
  const artifactKind = classifyMobileArtifact(relativePath)
  if (artifactKind === 'html') {
    return 'html'
  }
  if (artifactKind === 'vector') {
    return 'svg'
  }
  return isMarkdownPath(relativePath) ? 'markdown' : 'text'
}

export function saveErrorMessageFromPreviewResult(result: MobileFilePreviewResult): string {
  return result.status === 'error' || result.status === 'waiting'
    ? result.message
    : translate('files.filePreviewScreen.saveFailed', 'Unable to save file')
}
