import * as z from 'zod'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

// Up next's actions; the list itself comes with the bot's Activity.
export const suggestionStart = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.suggestions.start',
  read: rpcResultVariant('suggestion-started', z.looseObject({ ask: z.string() }))
})

export const suggestionDismiss = deferredRpc.requireResultOrThrowMessage({
  method: 'bots.suggestions.dismiss',
  read: rpcResultVariant('suggestion-dismissed', z.unknown())
})

export const lookAroundNow = deferredRpc.requireResultOrThrowMessage({
  name: 'bots.look-around.look-now',
  method: 'bots.lookAround.lookNow',
  read: rpcResultVariant('look-started', z.unknown())
})

export const upNextSeen = deferredRpc.requireResultOrThrowMessage({
  name: 'bots.up-next.seen',
  method: 'bots.upNext.seen',
  read: rpcResultVariant('up-next-seen', z.unknown())
})
