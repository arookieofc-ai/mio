import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import type { MobileFileMedia } from './mobile-file-media'
import type { MobileTerminalArtifactPreviewSource } from '../terminal-artifacts/mobile-terminal-artifact-grant-refresh'
import type { RpcFailure } from '../../transport/rpc/rpc-wire-types'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'

export const MOBILE_MEDIA_CHUNK_BYTES = 384 * 1024
export const MOBILE_MEDIA_MAX_BYTES = 256 * 1024 * 1024

const mediaBytes: typeof Uint8Array & {
  fromBase64?(value: string): Uint8Array<ArrayBuffer>
} = Uint8Array

const statSchema = z.looseObject({
  size: z.number().int().nonnegative(),
  isDirectory: z.boolean(),
  mtime: z.number().finite(),
  ctime: z.number().finite().optional()
})
const chunkSchema = z.looseObject({
  contentBase64: z
    .string()
    .max((MOBILE_MEDIA_CHUNK_BYTES * 4) / 3)
    .refine((value) => value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value)),
  bytesRead: z.number().int().min(0).max(MOBILE_MEDIA_CHUNK_BYTES),
  eof: z.boolean()
})

const statRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.media-preview-stat',
    method: 'files.stat',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('media-file-stat', statSchema)
  })
)
const chunkRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.media-preview-chunk',
    method: 'files.readChunk',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('media-file-chunk', chunkSchema)
  })
)
const terminalArtifactStatRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.terminal-artifact-stat',
    method: 'files.statTerminalArtifact',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('media-file-stat', statSchema)
  })
)
const terminalArtifactChunkRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'files.terminal-artifact-chunk',
    method: 'files.readTerminalArtifactChunk',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('media-file-chunk', chunkSchema)
  })
)

export type MobileMediaDownloadTarget =
  | Pick<MobileFileMedia, 'worktreeId' | 'relativePath'>
  | { source: 'terminalArtifact'; artifact: MobileTerminalArtifactPreviewSource }

export type MobileMediaStat = {
  size: number
  mtime: number
  ctime?: number
}

export type MobileMediaDownloadOptions = {
  /** A file being shared may be empty; a preview has nothing to play then. */
  allowEmpty?: boolean
  /** Cap below the 256 MB media ceiling (e.g. chunked HTML previews). */
  maxBytes?: number
  /** Return an already-loaded page when stat proves the file has not changed. */
  reuseCached?: (stat: MobileMediaStat) => string | null | Promise<string | null>
  /** Observe each decoded chunk before it reaches the sink. */
  onChunk?: (bytes: Uint8Array) => void
  /** Renew a stale terminal-artifact grant when stat refuses it. */
  refreshTerminalArtifactSource?: (
    source: MobileTerminalArtifactPreviewSource,
    refusal: RpcFailure['error'],
    signal?: AbortSignal
  ) => Promise<MobileTerminalArtifactPreviewSource | null>
}

export type MobileMediaSink = {
  append(bytes: Uint8Array<ArrayBuffer>): void
  finish(): string
  dispose(): void
}

// Typed so the shell can tell the page an update is needed; retrying cannot help.
export class MobileMediaHostOutdatedError extends Error {
  constructor() {
    super('Update Mio on your desktop to preview media files on mobile')
    this.name = 'MobileMediaHostOutdatedError'
  }
}

// Typed so the shell can name the limit to the page; retrying cannot help.
export class MobileMediaTooLargeError extends Error {
  constructor() {
    super('Files larger than 256 MB cannot be previewed on mobile')
    this.name = 'MobileMediaTooLargeError'
  }
}

export async function downloadMobileFileMedia(
  client: MobileFilePreviewRpcSender,
  media: MobileMediaDownloadTarget,
  sink: MobileMediaSink,
  signal: AbortSignal,
  onProgress: (bytes: number, total: number) => void,
  download: MobileMediaDownloadOptions = {}
): Promise<string> {
  const options = { failWhenDisconnected: true, timeoutMs: 30_000, signal }
  let activeArtifact = 'source' in media ? media.artifact : null
  const worktreeParams =
    'source' in media
      ? null
      : { worktree: `id:${media.worktreeId}`, relativePath: media.relativePath }
  const artifactParams = (artifact: MobileTerminalArtifactPreviewSource) => ({
    worktree: `id:${artifact.worktreeId}`,
    absolutePath: artifact.absolutePath,
    grantId: artifact.grantId
  })
  const requestStat = () =>
    activeArtifact
      ? terminalArtifactStatRead.request(client, artifactParams(activeArtifact), options)
      : statRead.request(client, worktreeParams!, options)
  const interpretStat = (reply: Awaited<ReturnType<typeof requestStat>>) =>
    activeArtifact ? terminalArtifactStatRead.interpret(reply) : statRead.interpret(reply)
  const requestChunk = (offset: number, length: number) =>
    activeArtifact
      ? terminalArtifactChunkRead.request(
          client,
          { ...artifactParams(activeArtifact), offset, length },
          options
        )
      : chunkRead.request(client, { ...worktreeParams!, offset, length }, options)
  const interpretChunk = (reply: Awaited<ReturnType<typeof requestChunk>>) =>
    activeArtifact ? terminalArtifactChunkRead.interpret(reply) : chunkRead.interpret(reply)
  try {
    checkDownloadActive(signal)
    let statReply = await requestStat()
    if (!statReply.ok && activeArtifact && download.refreshTerminalArtifactSource) {
      const refreshed = await download.refreshTerminalArtifactSource(
        activeArtifact,
        statReply.error,
        signal
      )
      if (refreshed && !signal.aborted) {
        activeArtifact = refreshed
        statReply = await requestStat()
      }
    }
    if (
      !statReply.ok &&
      isMobileMethodUnavailableError(statReply.error.code, statReply.error.message)
    ) {
      throw new MobileMediaHostOutdatedError()
    }
    const stat = interpretStat(statReply)
    checkDownloadActive(signal)
    if (stat.isDirectory || (stat.size === 0 && !download.allowEmpty)) {
      throw new Error('This file has no playable media')
    }
    const maxBytes = download.maxBytes ?? MOBILE_MEDIA_MAX_BYTES
    if (stat.size > maxBytes) {
      throw new MobileMediaTooLargeError()
    }
    const cached = await download.reuseCached?.({
      size: stat.size,
      mtime: stat.mtime,
      ctime: stat.ctime
    })
    checkDownloadActive(signal)
    if (cached !== null && cached !== undefined) {
      return cached
    }
    let offset = 0
    while (offset < stat.size) {
      checkDownloadActive(signal)
      const length = Math.min(MOBILE_MEDIA_CHUNK_BYTES, stat.size - offset)
      const chunkReply = await requestChunk(offset, length)
      if (
        !chunkReply.ok &&
        isMobileMethodUnavailableError(chunkReply.error.code, chunkReply.error.message)
      ) {
        throw new MobileMediaHostOutdatedError()
      }
      const chunk = interpretChunk(chunkReply)
      checkDownloadActive(signal)
      const bytes =
        mediaBytes.fromBase64?.(chunk.contentBase64) ?? decodeBase64Bytes(chunk.contentBase64)
      if (
        bytes.byteLength !== chunk.bytesRead ||
        chunk.bytesRead === 0 ||
        chunk.bytesRead > length ||
        (chunk.eof && offset + chunk.bytesRead !== stat.size)
      ) {
        throw new Error('File changed during download. Retry the preview')
      }
      download.onChunk?.(bytes)
      sink.append(bytes)
      offset += chunk.bytesRead
      onProgress(offset, stat.size)
    }
    const latest = interpretStat(await requestStat())
    checkDownloadActive(signal)
    if (
      latest.isDirectory ||
      latest.size !== stat.size ||
      latest.mtime !== stat.mtime ||
      (stat.ctime !== undefined && latest.ctime !== stat.ctime)
    ) {
      throw new Error('File changed during download. Retry the preview')
    }
    return sink.finish()
  } catch (error) {
    sink.dispose()
    throw error
  }
}

function checkDownloadActive(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error('Media download cancelled')
  }
}
