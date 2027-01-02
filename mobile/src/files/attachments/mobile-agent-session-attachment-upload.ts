import * as z from 'zod'
import {
  agentSessionAttachmentAppends,
  agentSessionAttachmentUploadDestination,
  base64DecodedByteLength,
  type AgentSessionAttachmentUploadCommitResult
} from '../../../../src/shared/agent-session/agent-session-attachments'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

const uploadSlotSchema = z.looseObject({ uploadId: z.string() })
const storedAttachmentSchema = z.looseObject({
  path: z.string(),
  name: z.string(),
  byteLength: z.number()
})

const attachmentUploadStart = deferredRpc.requireResultOrThrowMessage({
  name: 'agent-session-attachment.upload-start',
  method: 'agentSessionAttachment.uploadStart',
  read: rpcResultVariant('agent-session-attachment-upload-slot', uploadSlotSchema)
})

const attachmentUploadAppend = deferredRpc.requireResultOrThrowMessage({
  name: 'agent-session-attachment.upload-append',
  method: 'agentSessionAttachment.uploadAppend',
  read: rpcResultVariant('agent-session-attachment-chunk-appended', z.unknown())
})

const attachmentUploadCommit = deferredRpc.requireResultOrThrowMessage({
  name: 'agent-session-attachment.upload-commit',
  method: 'agentSessionAttachment.uploadCommit',
  read: rpcResultVariant('agent-session-attachment-stored', storedAttachmentSchema)
})

/** Its own outcome is discarded: the failure that brought the caller here is the one to report. */
const attachmentUploadAbort = deferredRpc.successOrSkip({
  name: 'agent-session-attachment.upload-abort-or-skip',
  method: 'agentSessionAttachment.uploadAbort',
  read: rpcResultVariant('agent-session-attachment-upload-aborted', z.unknown())
})

type MobileAgentSessionAttachmentRpcSender = Parameters<typeof attachmentUploadStart.request>[0]

export async function uploadMobileAgentSessionAttachment(
  client: MobileAgentSessionAttachmentRpcSender,
  args: { sessionId: string; name: string; base64: string }
): Promise<AgentSessionAttachmentUploadCommitResult> {
  const { uploadId } = attachmentUploadStart.interpret(
    await attachmentUploadStart.request(client, {
      ...agentSessionAttachmentUploadDestination(args.sessionId),
      name: args.name,
      byteLength: base64DecodedByteLength(args.base64)
    })
  )
  try {
    for (const chunk of agentSessionAttachmentAppends(args.base64)) {
      attachmentUploadAppend.interpret(
        await attachmentUploadAppend.request(client, { uploadId, ...chunk })
      )
    }
    return attachmentUploadCommit.interpret(
      await attachmentUploadCommit.request(client, { uploadId })
    )
  } catch (error) {
    await attachmentUploadAbort.request(client, { uploadId }).catch(() => {})
    throw error
  }
}
