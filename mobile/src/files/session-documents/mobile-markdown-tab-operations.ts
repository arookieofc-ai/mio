import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { sessionLaunchUnreadReplySchema } from '../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Keep the host’s file-exists message so note creation can retry.
export const sessionMarkdownNoteCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'files.create-markdown-note',
  method: 'files.createFile',
  read: rpcResultVariant('markdown-note-created', sessionLaunchUnreadReplySchema)
})

import { markdownTabDocumentSchema } from './mobile-markdown-tab-reply-schema'

// Inspect renderer_unavailable before interpretation so headless hosts can fall back to disk.
export const markdownTabRead = deferredRpc.requireResultOrThrowMessage({
  name: 'markdown.read-tab',
  method: 'markdown.readTab',
  read: rpcResultVariant('markdown-tab-doc', markdownTabDocumentSchema)
})

export const markdownTabSave = deferredRpc.requireResultOrThrowMessage({
  name: 'markdown.save-tab',
  method: 'markdown.saveTab',
  read: rpcResultVariant('markdown-tab-doc', markdownTabDocumentSchema)
})
