import * as z from 'zod'
import { BotTidyUpViewSchema } from '../../../src/shared/bots/bot-tidy-up'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

// A bot's Tidy-up on its host: its state and last summary, Tidy now, and Undo of the last one.
export const tidyUpGet = deferredRpc.requireResultOrThrowMessage({
  name: 'bots.tidy-up.get',
  method: 'bots.tidyUp.get',
  read: rpcResultVariant('tidy-up', z.looseObject({ tidyUp: BotTidyUpViewSchema }))
})

export const tidyUpNow = deferredRpc.requireResultOrThrowMessage({
  name: 'bots.tidy-up.now',
  method: 'bots.tidyUp.now',
  read: rpcResultVariant('tidy-up-started', z.unknown())
})

export const tidyUpUndo = deferredRpc.requireResultOrThrowMessage({
  name: 'bots.tidy-up.undo',
  method: 'bots.tidyUp.undo',
  read: rpcResultVariant(
    'tidy-up-undone',
    z.looseObject({ undone: z.boolean(), tidyUp: BotTidyUpViewSchema })
  )
})
