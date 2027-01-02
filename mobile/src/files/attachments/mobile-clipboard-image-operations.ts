import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  clipboardImagePathSchema,
  clipboardImageUnreadReplySchema,
  clipboardImageUploadSlotSchema
} from './clipboard-image-reply-schema'

// Preserve host transfer errors because the composer displays them verbatim.

// Inspect method_not_found on the raw reply to allow the older-host single-frame fallback.
export const clipboardImageUploadStart = deferredRpc.requireResultOrThrowMessage({
  name: 'clipboard.start-image-upload',
  method: 'clipboard.startImageUpload',
  read: rpcResultVariant('clipboard-image-upload-slot', clipboardImageUploadSlotSchema)
})

export const clipboardImageUploadAppend = deferredRpc.requireResultOrThrowMessage({
  name: 'clipboard.append-image-upload-chunk',
  method: 'clipboard.appendImageUploadChunk',
  read: rpcResultVariant('clipboard-image-chunk-appended', clipboardImageUnreadReplySchema)
})

export const clipboardImageUploadCommit = deferredRpc.requireResultOrThrowMessage({
  name: 'clipboard.commit-image-upload',
  method: 'clipboard.commitImageUpload',
  read: rpcResultVariant('clipboard-image-path', clipboardImagePathSchema)
})

export const clipboardImageSaveAsTempFile = deferredRpc.requireResultOrThrowMessage({
  name: 'clipboard.save-image-as-temp-file',
  method: 'clipboard.saveImageAsTempFile',
  read: rpcResultVariant('clipboard-image-path', clipboardImagePathSchema)
})

// Abort cleanup must not replace the upload error the caller is about to report.
export const clipboardImageUploadAbort = deferredRpc.successOrSkip({
  name: 'clipboard.abort-image-upload-or-skip',
  method: 'clipboard.abortImageUpload',
  read: rpcResultVariant('clipboard-image-upload-aborted', clipboardImageUnreadReplySchema)
})

export type MobileClipboardImageRpcSender = Parameters<typeof clipboardImageUploadStart.request>[0]
