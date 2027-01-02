import { BotAccessDecide, BotAccessRedeem } from '../../../../shared/rpc-contract/bots-params'
import {
  BOT_ACCESS_HOST_ERRORS,
  botAccessHost as accessHost,
  decideHostAccessRequest,
  listHostAccessRequests,
  redeemHostAccessRequest
} from '../../../bots/bot-access-host'
import { workspaceMethod } from './method-by-permission'
import { ownerOnly } from './bots-caller-gates'

// Requests to be let onto a bot's Who can ask list.
export const BOT_ACCESS_METHODS = [
  // Answered as this host's Mio account; any paired client may, behind its own confirm (decision D3).
  // From the host's store, so every window's and phone's re-read on botsChanged costs no cloud call.
  workspaceMethod(
    'bots.access.list',
    null,
    async (_params, { runtime }) =>
      runtime.botAccessWatch?.list() ?? listHostAccessRequests(accessHost(runtime))
  ),
  workspaceMethod('bots.access.decide', BotAccessDecide, async (params, context) => {
    ownerOnly(context, 'Only your owner answers access requests, in Mio.')
    const { runtime, pairedDeviceId } = context
    const result = await decideHostAccessRequest(
      accessHost(runtime),
      params,
      pairedDeviceId ?? null
    )
    // The answered request leaves every window's and phone's list now, not on the next tick.
    if (result.ok || result.error === BOT_ACCESS_HOST_ERRORS.notWaiting) {
      void runtime.botAccessWatch?.answered(params.requestId)
    }
    return result
  }),
  workspaceMethod('bots.access.redeem', BotAccessRedeem, async (params, { runtime }) =>
    redeemHostAccessRequest(accessHost(runtime), params)
  )
]
