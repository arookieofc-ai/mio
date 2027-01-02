import { join } from 'node:path'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import type {
  AgentModelCatalogProbe,
  AgentModelCatalogProgress
} from '../../native-chat/agent-model-catalog/agent-model-catalog-discovery'
import {
  runAgentModelCatalogSession,
  type runAgentModelCatalogListing
} from '../../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'
import type { ProviderAcquisitionConnection } from '../../provider-process/provider-acquisition-starts'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import {
  createAcpAgentConnection,
  type AcpAgentConnectionOptions
} from '../process/acp-agent-connection'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import { acpRunFolder } from '../launch/acp-private-temp'
import { AcpAgentExitedError } from '../transport/acp-errors'
import type { enterAcpListingGate } from './acp-listing-launch-gate'
import { cleanupAcpListingSession } from './acp-listing-session-discard'
import {
  acpListingAuthContext,
  readAcpProbeSessionModels,
  type AcpModelCatalogSessionConnection,
  type AcpReadSessionModelsResult
} from './acp-listing-session-models'
import type { AcpSessionModelDiscovery } from './acp-model-discovery-policy'

type AcpSessionListingConnect = (
  launch: ProviderProcessLaunch,
  options: AcpAgentConnectionOptions
) => AcpModelCatalogSessionConnection & ProviderAcquisitionConnection

export async function runAcpSessionModelListing(input: {
  spec: AcpLaunchSpec
  listing: AcpSessionModelDiscovery
  accountHome: Parameters<AgentModelCatalogProbe>[0]
  workspace: string
  launch: ProviderProcessLaunch & { cwd: string }
  prefixArgs: readonly string[]
  connectionOptions: AcpAgentConnectionOptions
  run: { label: string; signal: AbortSignal | undefined; timeoutMs: null }
  gate: ReturnType<typeof enterAcpListingGate>
  env: Record<string, string>
  antigravityChatAuth?: AntigravityChatAuthConfig
  dataDirectory: string
  connectSession?: AcpSessionListingConnect
  runListing?: typeof runAgentModelCatalogListing
  operation?: StructuredAgentResolutionOperation
  selectedModels?: readonly string[]
  launchedModel?: string
  publish?: AgentModelCatalogProgress
}): Promise<AcpReadSessionModelsResult> {
  const { spec, listing, workspace, launch, prefixArgs, gate, operation } = input
  // Remove disposable session storage after the process closes.
  const folderArgs = listing.sessionFolderArgs
  // Without a chat's folder, the account's models list in an empty private one.
  const inPrivateFolder = listing.inPrivateFolder || !workspace
  const listInSession = async (model: string | undefined) => {
    const folder =
      folderArgs || inPrivateFolder
        ? await acpRunFolder(join(input.dataDirectory, 'acp-listing-sessions', spec.agent))
        : null
    const sessionCwd = inPrivateFolder && folder ? folder.path : workspace
    const started: string[] = []
    let listingProcess: ProviderAcquisitionConnection | undefined
    try {
      assertStructuredAgentResolutionCurrent(operation)
      const args = [
        ...prefixArgs,
        ...spec.args({ fullAccess: false, pluginDirs: [], model }),
        ...(folderArgs && folder ? folderArgs(folder.path) : [])
      ]
      const auth = acpListingAuthContext(input.env, input.antigravityChatAuth, args, launch.cwd)
      return await runAgentModelCatalogSession<
        AcpModelCatalogSessionConnection,
        AcpReadSessionModelsResult
      >(
        () =>
          (listingProcess = gate.retain(
            (input.connectSession ?? createAcpAgentConnection)(
              { ...launch, args },
              input.connectionOptions
            )
          )),
        (connection, ready) =>
          readAcpProbeSessionModels({
            spec,
            listing,
            connection,
            workspace: sessionCwd,
            operation,
            selectedModels: input.selectedModels,
            launchedModel: model,
            ready,
            publish: input.publish,
            onSessionStarted: (sessionId) => started.push(sessionId),
            authContext: auth
          }),
        input.run
      )
    } finally {
      await cleanupAcpListingSession({
        agent: spec.agent,
        listing,
        accountHome: input.accountHome,
        sessionCwd,
        launch: { ...launch, prefixArgs },
        runListing: input.runListing,
        sessionIds: started,
        listingProcess,
        folder,
        hasExited: gate.hasExited,
        shouldRunDeferred: () => !gate.signal?.aborted
      })
    }
  }
  try {
    return await listInSession(input.launchedModel)
  } catch (error) {
    // OMP exits before ACP on a model it cannot start (a stale `:level` id); list without it.
    if (input.launchedModel === undefined || !(error instanceof AcpAgentExitedError)) {
      throw error
    }
    assertStructuredAgentResolutionCurrent(operation)
    return { ...(await listInSession(undefined)), attemptedModels: [input.launchedModel] }
  }
}
