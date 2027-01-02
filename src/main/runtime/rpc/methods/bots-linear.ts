// `bots.linear.*`: the host account's Linear links, as this host's own Mio account.
import {
  BotLinearDefaultBot,
  BotLinearMembers,
  BotLinearWorkspace
} from '../../../../shared/rpc-contract/bots-connector-setup-params'
import { clearWorkspaceLogin } from '../../../linear/accounts/linear-login-store'
import { accountsAdminMethod } from './method-by-permission'
import { withHostCloudClient } from './bots-slack'

export const BOT_LINEAR_METHODS = [
  accountsAdminMethod('bots.linear.state', null, async (_params, context) =>
    withHostCloudClient(context, (client) => client.linearState())
  ),
  accountsAdminMethod('bots.linear.unlink', BotLinearWorkspace, async ({ workspaceId }, context) =>
    withHostCloudClient(context, async (client) => {
      const unlinked = await client.unlinkLinear(workspaceId)
      // The login came with the link; it goes with it.
      if (unlinked.ok) {
        await clearWorkspaceLogin(workspaceId)
      }
      return unlinked
    })
  ),
  accountsAdminMethod(
    'bots.linear.members',
    BotLinearMembers,
    async ({ workspaceId, query }, context) =>
      withHostCloudClient(context, (client) => client.linearMembers(workspaceId, query))
  ),
  accountsAdminMethod(
    'bots.linear.setDefaultBot',
    BotLinearDefaultBot,
    async ({ workspaceId, botId }, context) =>
      withHostCloudClient(context, (client) => client.setLinearDefaultBot(workspaceId, botId))
  )
]
