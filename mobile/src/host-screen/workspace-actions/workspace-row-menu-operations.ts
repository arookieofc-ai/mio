import * as z from 'zod'
import { salvagedOptional } from '../../../../src/shared/validation/zod-salvage'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { hostScreenUnreadReplySchema } from '../host-screen-reply-schema'

// Null: a desktop from before per-workspace mute, whose strict ui.set would refuse the field.
const notificationMutesSchema = z
  .looseObject({
    ui: z.looseObject({
      notificationsMutedByWorktree: salvagedOptional(
        'notificationsMutedByWorktree',
        z.record(z.string(), z.boolean())
      )
    })
  })
  .transform((reply) => reply.ui.notificationsMutedByWorktree ?? null)

export const workspaceNotificationMutesRead = deferredRpc.successOrSkip({
  name: 'ui.workspace-notification-mutes-or-skip',
  method: 'ui.get',
  read: rpcResultVariant('workspace-notification-mutes', notificationMutesSchema)
})

export const workspaceNotificationMutesWrite = deferredRpc.successOrSkip({
  name: 'ui.set-workspace-notification-mutes-or-skip',
  method: 'ui.set',
  read: rpcResultVariant('workspace-notification-mutes-written', hostScreenUnreadReplySchema)
})

export const workspaceNotificationMuteSet = deferredRpc.successOrSkip({
  name: 'ui.set-workspace-notification-muted-or-skip',
  method: 'ui.setWorkspaceNotificationMuted',
  read: rpcResultVariant('workspace-notification-mute-set', notificationMutesSchema)
})

// Optimistic row writes; a refusal puts the row back.
export const worktreeReadStateWrite = deferredRpc.successOrSkip({
  name: 'worktree.set-unread-or-skip',
  method: 'worktree.set',
  read: rpcResultVariant('unread-written', hostScreenUnreadReplySchema)
})

export const worktreeStatusWrite = deferredRpc.successOrSkip({
  name: 'worktree.set-status-or-skip',
  method: 'worktree.set',
  read: rpcResultVariant('status-written', hostScreenUnreadReplySchema)
})
