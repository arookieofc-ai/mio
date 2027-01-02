import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  filePreviewImageSchema,
  filePreviewTextSchema,
  fileWriteReplySchema,
  terminalPathResolutionSchema
} from './file-preview-reply-schema'

// Skip refusals so the screen can map host code/message to copy and refresh stale artifact grants; acceptance policies expose no refusal code.
// Malformed accepted replies throw into previewError. Split text/image readers by the same classifyMobileArtifact predicate used by request and response.

export const filePreviewTextRead = deferredRpc.successOrSkip({
  name: 'files.preview-text-or-skip',
  method: 'files.read',
  read: rpcResultVariant('file-preview-text', filePreviewTextSchema)
})

export const filePreviewImageRead = deferredRpc.successOrSkip({
  name: 'files.preview-image-or-skip',
  method: 'files.readPreview',
  read: rpcResultVariant('file-preview-image', filePreviewImageSchema)
})

export const terminalArtifactTextRead = deferredRpc.successOrSkip({
  name: 'files.terminal-artifact-text-or-skip',
  method: 'files.readTerminalArtifact',
  read: rpcResultVariant('file-preview-text', filePreviewTextSchema)
})

export const terminalArtifactImageRead = deferredRpc.successOrSkip({
  name: 'files.terminal-artifact-image-or-skip',
  method: 'files.readTerminalArtifactPreview',
  read: rpcResultVariant('file-preview-image', filePreviewImageSchema)
})

export const terminalArtifactWrite = deferredRpc.successOrSkip({
  name: 'files.write-terminal-artifact-or-skip',
  method: 'files.writeTerminalArtifact',
  read: rpcResultVariant('artifact-written', fileWriteReplySchema)
})

// The reply is { ok } or { ok: false, diskConflict }; parseFileWriteResult reads it, so require no members.
export const worktreeFileGuardedWrite = deferredRpc.successOrSkip({
  name: 'files.write-if-unchanged-or-skip',
  method: 'files.writeIfUnchanged',
  read: rpcResultVariant('file-write-result', fileWriteReplySchema)
})

// Refusal leaves the stale grant in place.
export const terminalArtifactPathResolve = deferredRpc.successOrSkip({
  name: 'files.resolve-terminal-path-or-skip',
  method: 'files.resolveTerminalPath',
  read: rpcResultVariant('terminal-path-resolution', terminalPathResolutionSchema)
})

export type MobileFilePreviewRpcSender = Parameters<typeof filePreviewTextRead.request>[0]
