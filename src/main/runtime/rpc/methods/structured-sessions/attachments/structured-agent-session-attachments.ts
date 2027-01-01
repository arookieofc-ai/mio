// Store client chat attachments on this host under the structured-session gate, separate from session-host access.
// Negotiate attachments.v1; older hosts return method_not_found.

import { workspaceMethod } from '../../method-by-permission'
import type { RpcContext } from '../../../core'
import {
  requireInstalledStructuredHost,
  structuredCallerFor
} from '../creation/structured-agent-session-gate'
import {
  AttachmentReadParams,
  AttachmentTextReadParams,
  AttachmentUploadAppendParams,
  AttachmentUploadIdParams,
  AttachmentUploadStartParams
} from '../../../../../../shared/rpc-contract/structured-agent-session/agent-session-attachment-params'
import { remoteFileContentBudget } from '../../files/files-remote-content-budget'
import type { AgentSessionAttachmentStore } from '../../../../../native-chat/agent-session-attachments/agent-session-attachment-store'
import { getAgentSessionAttachmentStore } from '../../../../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { botItemOwnerActor } from '../../bots-caller-gates'
import { resolveItem } from '../../bots-items-write-support'

async function requireStore(
  ctx: RpcContext
): Promise<{ store: AgentSessionAttachmentStore; callerKey: string }> {
  await requireInstalledStructuredHost(ctx)
  const store = getAgentSessionAttachmentStore()
  if (!store) {
    throw new Error('Chat attachments are not available on this host')
  }
  return { store, callerKey: structuredCallerFor(ctx).callerKey }
}

export const STRUCTURED_AGENT_SESSION_ATTACHMENT_METHODS = [
  workspaceMethod(
    'agentSessionAttachment.readTextChunk',
    AttachmentTextReadParams,
    async (params, ctx) => {
      const { store } = await requireStore(ctx)
      return store.readTextChunk(params, remoteFileContentBudget(ctx.clientKind, ctx.requestId))
    }
  ),
  workspaceMethod(
    'agentSessionAttachment.uploadStart',
    AttachmentUploadStartParams,
    async (params, ctx) => {
      if ('item' in params) {
        botItemOwnerActor(ctx)
        const { runtime } = ctx
        const item = await resolveItem(runtime.botItems.store(), params.item)
        if (!runtime.bots.list().some((bot) => bot.id === item.ownerBotId)) {
          throw new Error('The bot that owns this item is gone')
        }
        const { store, callerKey } = await requireStore(ctx)
        return store.stageUpload({ callerKey, name: params.name, byteLength: params.byteLength })
      }
      const { store, callerKey } = await requireStore(ctx)
      return store.startUpload({ callerKey, ...params })
    }
  ),
  workspaceMethod(
    'agentSessionAttachment.uploadAppend',
    AttachmentUploadAppendParams,
    async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.appendChunk({ callerKey, ...params })
    }
  ),
  workspaceMethod(
    'agentSessionAttachment.uploadCommit',
    AttachmentUploadIdParams,
    async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.commitUpload({ callerKey, uploadId: params.uploadId })
    }
  ),
  workspaceMethod(
    'agentSessionAttachment.uploadAbort',
    AttachmentUploadIdParams,
    async (params, ctx) => {
      const { store, callerKey } = await requireStore(ctx)
      return store.abortUpload({ callerKey, uploadId: params.uploadId })
    }
  ),
  workspaceMethod('agentSessionAttachment.read', AttachmentReadParams, async (params, ctx) => {
    const { store } = await requireStore(ctx)
    // Bound remote replies or outbound-budget overflow closes the socket.
    return store.readPreview(params.path, remoteFileContentBudget(ctx.clientKind, ctx.requestId))
  })
]
