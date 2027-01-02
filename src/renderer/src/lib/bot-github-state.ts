// Each host account's GitHub link and installs as Mio Cloud reports them, read on demand and shared
// by every GitHub surface for that host (createConnectorHostState).
import {
  BOT_GITHUB_OFF,
  type ConnectorGitHubState,
  gitHubLinkedAccounts
} from '../../../shared/connector-bot-github-contract'
import { botGitHubCalls } from './bot-connector-host-calls'
import { connectorReturnUrl } from './browser-return-watch'
import {
  type AwaitConnectorOptions,
  type ConnectorWait,
  createConnectorHostState,
  type ConnectorView,
  readConnectorView
} from './connector-host-state'

/** `off`: the cloud has no GitHub yet, so every GitHub surface reads "Coming soon". */
export type BotGitHubView = ConnectorView<{ status: 'ready'; github: ConnectorGitHubState }>
export type GitHubWait = ConnectorWait
export type AwaitGitHubOptions = AwaitConnectorOptions

/** What a confirmed link or an install changes. */
function linkShape(current: BotGitHubView): string | null {
  if (current.status !== 'ready') {
    return null
  }
  const { installations } = current.github
  return JSON.stringify([
    gitHubLinkedAccounts(current.github).map((account) => account.userId),
    // Repositories too: adding some to an existing install keeps its id.
    installations.map((installation) => [
      installation.installationId,
      installation.repositories?.map((repository) => repository.fullName).sort() ?? null
    ])
  ])
}

const github = createConnectorHostState<BotGitHubView>({
  loading: { status: 'loading' },
  ask: (hostId) =>
    readConnectorView(
      () => botGitHubCalls(hostId).state(),
      BOT_GITHUB_OFF,
      (state) => ({ status: 'ready', github: state })
    ),
  shape: linkShape,
  returnUrl: (view) =>
    view.status === 'ready' ? connectorReturnUrl('github', view.github.installUrl) : null
})

export const readBotGitHub = github.read
export const refreshBotGitHub = github.refresh
/** Every change to any host's read state or wait. */
export const subscribeBotGitHub = github.subscribe
export const readGitHubAwait = github.readAwait
export const isGitHubWaitRunning = github.isWaitRunning
export const stopAwaitingGitHub = github.stopAwaiting
export const awaitGitHubChange = github.awaitChange
export const useBotGitHubRead = github.useRead
export const useBotGitHub = github.useView
export const useGitHubAwait = github.useAwait
