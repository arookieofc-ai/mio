// `bots.github.*`: the host account's GitHub link and installs, as this host's own Mio account.
import {
  BotGitHubDefaultBot,
  BotGitHubUnlink,
  BotGitHubUsers
} from '../../../../shared/rpc-contract/bots-connector-setup-params'
import { readGhSignIn } from '../../../bots/bot-local-sign-ins'
import { accountsAdminMethod } from './method-by-permission'
import { withHostCloudClient } from './bots-slack'

export const BOT_GITHUB_METHODS = [
  // What the owner sees is what the next hello says, so a finished install reaches GitHub at once.
  accountsAdminMethod('bots.github.state', null, async (_params, context) => {
    const [state, gh] = await Promise.all([
      withHostCloudClient(context, (client) => {
        const { runtime } = context
        const read = () => client.githubState()
        const installations = runtime.connectorGitHubInstallations
        return installations
          ? installations.track(runtime.getConnectorCloud()?.signedInAccount() ?? null, read)
          : read()
      }),
      readGhSignIn()
    ])
    return state.ok ? { ...state, value: { ...state.value, gh } } : state
  }),
  accountsAdminMethod('bots.github.users', BotGitHubUsers, async ({ query }, context) =>
    withHostCloudClient(context, (client) => client.githubUsers(query))
  ),
  accountsAdminMethod('bots.github.unlink', BotGitHubUnlink, async ({ userId }, context) =>
    withHostCloudClient(context, (client) => client.unlinkGitHub(userId))
  ),
  accountsAdminMethod(
    'bots.github.setDefaultBot',
    BotGitHubDefaultBot,
    async ({ botId, userId }, context) =>
      withHostCloudClient(context, (client) => client.setGitHubDefaultBot(botId, userId))
  )
]
