import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  browserProfileListSchema,
  browserTabCreatedSchema
} from './mobile-session-browser-reply-schema'

export const sessionBrowserTabCreate = deferredRpc.requireResultOrThrowMessage({
  name: 'browser.create-session-tab',
  method: 'browser.tabCreate',
  read: rpcResultVariant('browser-tab-created', browserTabCreatedSchema)
})

// Older hosts refuse it at the phone allow-list; that reads as no profiles to show.
export const browserProfileListRead = deferredRpc.successOrSkip({
  name: 'browser.profile-list',
  method: 'browser.profileList',
  read: rpcResultVariant('browser-profiles', browserProfileListSchema)
})
