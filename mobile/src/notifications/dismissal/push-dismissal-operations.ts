import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { missedNotificationsSchema } from '../push-registration/notification-reply-schema'

// Keep catch-up refusals nonthrowing: background reconciliation has no error screen and must leave banners for the next pass. Preserve nullish replies for the caller’s optional access.
export const pushMissedSinceRead = deferredRpc.successOrSkip({
  name: 'notifications.missed-since-or-skip',
  method: 'notifications.getMissedSince',
  read: rpcResultVariant('missed-notifications', missedNotificationsSchema)
})

export type MobilePushDismissalRpcSender = Parameters<typeof pushMissedSinceRead.request>[0]
