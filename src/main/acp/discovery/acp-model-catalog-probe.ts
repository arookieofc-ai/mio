import { readAgentCliVersion } from '../../agent-launch/preflight/agent-cli-version-probe'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { observeAcpForkSupport } from '../capabilities/acp-fork-support'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { homedir } from 'node:os'
import type { AgentCliVersionReader } from '../../agent-launch/preflight/agent-cli-version-probe'
import type {
  AgentModelCatalogProgress,
  AgentModelCatalogProbe,
  AgentModelCatalogLookup
} from '../../native-chat/agent-model-catalog/agent-model-catalog-discovery'
import { agentModelCatalogInputStamp } from '../../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'
import {
  runAgentModelCatalogListing,
  runAgentModelCatalogSession
} from '../../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'
import type { ProviderProcessLaunch } from '../../provider-process/provider-process-launch'
import type { ProviderAcquisitionConnection } from '../../provider-process/provider-acquisition-starts'
import { enterAcpListingGate } from './acp-listing-launch-gate'
import type { AgentSessionModelOption } from '../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import {
  createAcpAgentConnection,
  type AcpAgentConnectionOptions
} from '../process/acp-agent-connection'
import { acpClientInfo } from '../launch/acp-client-info'
import { acpListingDependsOnRelease, acpModelListingForRelease } from './acp-model-discovery-policy'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import { checkAcpLaunchVersion } from '../launch/acp-launch-version'
import { prepareAcpListingAccount } from './acp-listing-account'
import { acpLaunchSpecForAccount } from '../launch/acp-launch-command'
import {
  resolveAcpLaunchInvocation,
  type AcpLaunchInvocationDeps
} from '../launch/acp-structured-launch-resolution'
import type {
  AcpModelCatalogConnection,
  AcpModelCatalogSessionConnection
} from './acp-listing-session-models'
import { signedOutAsUnavailable } from './acp-listing-signed-out'
import { runAcpSessionModelListing } from './acp-session-model-listing'
import { sealSharedToolProcessChild } from '../../runtime/agent-session/environment/structured-session-child-env'
import { usesModelSpecificAcpEfforts } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { acpProbeProgramMissing } from './acp-probe-missing-program'

type AcpListingConnect<C> = (
  launch: ProviderProcessLaunch,
  options: AcpAgentConnectionOptions
) => C & ProviderAcquisitionConnection

export type AcpModelCatalogProbeDeps = AcpLaunchInvocationDeps & {
  resolveSavedEnvironment?: () => Promise<Record<string, string>>
  probeVersion?: AgentCliVersionReader
  connect?: AcpListingConnect<AcpModelCatalogConnection>
  connectSession?: AcpListingConnect<AcpModelCatalogSessionConnection>
  runListing?: typeof runAgentModelCatalogListing
}

/** Uses the same binary, account and scrubbed environment as chats. */
export function createAcpModelCatalogProbe(
  agentSpec: AcpLaunchSpec,
  deps: AcpModelCatalogProbeDeps
): AgentModelCatalogProbe {
  const resolve = async (
    accountHome: Parameters<AgentModelCatalogProbe>[0],
    workspace: string,
    lookup: AgentModelCatalogLookup = 'recover',
    operation?: StructuredAgentResolutionOperation
  ) => {
    assertStructuredAgentResolutionCurrent(operation)
    // A host install can list differently from Mio's managed one, so the account picks the spec.
    const spec = acpLaunchSpecForAccount(agentSpec, accountHome)
    const discovery = spec.modelDiscovery
    if (discovery.kind === 'unavailable') {
      throw new Error(discovery.reason)
    }
    // Start in home; only explicit chat-folder discovery reads project config.
    const cwd = deps.homePath ?? homedir()
    const { command, prefixArgs, env, envToDelete, antigravityChatAuth } =
      await resolveAcpLaunchInvocation(spec, accountHome, {
        ...deps,
        ...(lookup !== 'recover'
          ? {
              resolveEnvironment: deps.resolveSavedEnvironment ?? deps.resolveEnvironment,
              refreshEnvironmentAfterMiss: undefined
            }
          : {}),
        operation,
        resolveWorkingDirectory: () => cwd
      })
    assertStructuredAgentResolutionCurrent(operation)
    const managedConfig =
      'locator' in accountHome && accountHome.locator.kind === 'managed'
        ? readEnvironmentVariable(env, 'OPENCODE_CONFIG')
        : undefined
    const modelFiles =
      spec.modelConfigFiles?.({ env, homePath: cwd, directory: workspace || cwd }) ?? []
    const configFiles = managedConfig ? [...modelFiles, managedConfig] : modelFiles
    return {
      answerSignIn: spec.signIn?.answered,
      identity: { command, prefixArgs, cwd, workspace },
      missing: await acpProbeProgramMissing(command, env, cwd),
      inputStamp: JSON.stringify(
        await Promise.all(
          [
            ...new Set([cwd, ...(discovery.kind === 'command' && workspace ? [workspace] : [])])
          ].map((directory) =>
            agentModelCatalogInputStamp({
              command,
              prefixArgs,
              cwd: directory,
              env,
              configFiles
            })
          )
        )
      ),
      run: async (
        signal?: AbortSignal,
        runOperation = operation,
        selectedModels?: readonly string[],
        publish?: AgentModelCatalogProgress
      ) => {
        const options = { signal, operation: runOperation, selectedModels }
        const operation = runOperation
        assertStructuredAgentResolutionCurrent(operation)
        const release = await checkAcpLaunchVersion(
          spec,
          { command, prefixArgs, cwd, env, operation },
          acpListingDependsOnRelease(discovery),
          deps.probeVersion ?? ((input) => readAgentCliVersion({ ...input, timeoutMs: null }))
        )
        assertStructuredAgentResolutionCurrent(operation)
        if (release.status === 'tooOld') {
          throw new Error(`${spec.agent} at ${command} does not run structured chats`)
        }
        const listing = acpModelListingForRelease(discovery, release.version)
        if (listing === null) {
          throw new Error(`${spec.agent} at ${command} lists its models only through its chats`)
        }
        const gate = enterAcpListingGate(spec.launchGate, options.signal)
        let models: AgentSessionModelOption[]
        let attemptedModels: string[] | undefined
        let offlineFallback = false
        try {
          await prepareAcpListingAccount(spec, env, antigravityChatAuth, () =>
            assertStructuredAgentResolutionCurrent(operation)
          )
          const launch = {
            command,
            args: [...prefixArgs, ...spec.args({ fullAccess: false, pluginDirs: [] })],
            cwd,
            // A shared tool process started by this listing keeps its environment for later chats.
            ...(spec.sharedToolProcess
              ? await sealSharedToolProcessChild(env, envToDelete)
              : { env, envToDelete })
          }
          // Chats send this identity, and some servers list models only to clients they allowlist.
          const connectionOptions = { clientInfo: acpClientInfo(spec) }
          const run = { label: spec.agent, signal: gate.signal, timeoutMs: null }
          // OMP records every model switch as account usage; starting on the picked model records none.
          const launchedModel =
            spec.launchesWithModel && usesModelSpecificAcpEfforts(spec.agent)
              ? options?.selectedModels?.[0]
              : undefined
          if (listing.kind === 'command') {
            const stdout = await (deps.runListing ?? runAgentModelCatalogListing)(
              {
                command,
                args: [...prefixArgs, ...listing.args],
                cwd: workspace || cwd,
                env,
                envToDelete
              },
              { site: `${spec.agent}-model-catalog-probe`, signal: gate.signal, timeoutMs: null }
            )
            models = listing.parse(stdout)
          } else if (listing.kind === 'session') {
            const result = await runAcpSessionModelListing({
              spec,
              listing,
              accountHome,
              workspace,
              launch,
              prefixArgs,
              connectionOptions,
              run,
              gate,
              env,
              antigravityChatAuth,
              dataDirectory: deps.dataDirectory,
              connectSession: deps.connectSession,
              runListing: deps.runListing,
              operation,
              selectedModels: options.selectedModels,
              launchedModel,
              publish
            })
            models = result.models
            attemptedModels = result.attemptedModels
          } else {
            models = await runAgentModelCatalogSession(
              () =>
                gate.retain((deps.connect ?? createAcpAgentConnection)(launch, connectionOptions)),
              async (connection) => {
                const initialized = await connection.initialize()
                assertStructuredAgentResolutionCurrent(operation)
                observeAcpForkSupport(spec.agent, initialized)
                const listed = await listing.read(initialized, connection)
                if (listing.isOfflineFallback?.(initialized)) {
                  offlineFallback = true
                }
                return listed
              },
              run
            )
          }
        } catch (error) {
          throw gate.stopped(error)
        } finally {
          gate.leave()
        }
        if (models.length === 0) {
          throw new Error(`${spec.agent} listed no models`)
        }
        const fastModeSupport = models.some((model) => model.supportsFastMode === true)
          ? { supported: true as const }
          : undefined
        return {
          models,
          origin: 'probe' as const,
          ...(fastModeSupport ? { fastModeSupport } : {}),
          ...(attemptedModels ? { attemptedModels } : {}),
          ...(offlineFallback ? { offlineFallback: true as const } : {})
        }
      }
    }
  }
  const probe: AgentModelCatalogProbe = (home, options) =>
    resolve(home, options?.workspacePath ?? '', 'recover', options?.operation).then((resolved) =>
      resolved
        .run(options?.signal, options?.operation, options?.selectedModels, options?.publish)
        .catch(signedOutAsUnavailable(agentSpec.dialect, resolved.answerSignIn))
    )
  return Object.assign(probe, {
    resolve: async (...args: Parameters<typeof resolve>) => {
      const { answerSignIn, ...resolved } = await resolve(...args)
      return {
        ...resolved,
        run: (...runArgs: Parameters<typeof resolved.run>) =>
          resolved.run(...runArgs).catch(signedOutAsUnavailable(agentSpec.dialect, answerSignIn))
      }
    }
  })
}
