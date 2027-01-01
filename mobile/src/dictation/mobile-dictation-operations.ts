import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import { dictationSetupSchema, dictationUnreadReplySchema } from './dictation-reply-schema'

// Share refusal-message policy across dictation sends; fallback copy stays at each call site.
// Setup replies are checked; bodyless replies and the transcript read behind a staleness guard follow dictation-reply-schema.ts.

export const dictationSetupRead = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-setup',
  method: 'speech.models.list',
  read: rpcResultVariant('dictation-setup', dictationSetupSchema)
})

// The sheet polls models.list for progress; it never reads the download reply body.
export const dictationModelDownload = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-model-download',
  method: 'speech.models.download',
  read: rpcResultVariant('dictation-download-started', dictationUnreadReplySchema)
})

// Both writes replace the displayed setup without a refetch.
export const dictationModelDelete = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-model-delete',
  method: 'speech.models.delete',
  read: rpcResultVariant('dictation-setup', dictationSetupSchema)
})

export const dictationConfigWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-config',
  method: 'speech.dictation.setup',
  read: rpcResultVariant('dictation-setup', dictationSetupSchema)
})

export const dictationSessionStart = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-start',
  method: 'speech.dictation.start',
  read: rpcResultVariant('dictation-started', dictationUnreadReplySchema)
})

export const dictationAudioChunkSend = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-chunk',
  method: 'speech.dictation.chunk',
  read: rpcResultVariant('dictation-chunk-received', dictationUnreadReplySchema)
})

// Keep transcript reads after the caller’s staleness guard; moving them here would expose property-read failures from superseded dictation.
export const dictationSessionFinish = deferredRpc.requireResultOrThrowMessage({
  name: 'speech.dictation-finish',
  method: 'speech.dictation.finish',
  read: rpcResultVariant('dictation-finished', dictationUnreadReplySchema)
})

// Cancel callers already discarded local state and ignore cleanup failures; declare skip policy even though no caller interprets it.
export const dictationSessionCancel = deferredRpc.successOrSkip({
  name: 'speech.dictation-cancel-or-skip',
  method: 'speech.dictation.cancel',
  read: rpcResultVariant('dictation-cancelled', dictationUnreadReplySchema)
})
