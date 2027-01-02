import type { AcpStructuredConnection } from '../../process/acp-structured-connection'
import type { AcpStructuredLaunch } from '../../launch/acp-structured-launch-resolution'
import type { AcpStructuredOptions } from '../../options/acp-structured-options'
import type { AcpSessionStartOptions, AcpSessionStarted } from '../../protocol/acp-session-setup'
import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { AcpStructuredChild } from '../children/acp-structured-child'
import { withAcpSessionOpen } from '../../launch/acp-instructions'
import { startAcpSessionClassified } from '../../launch/acp-auth-error-classifier'
import {
  agentSessionFailureFact,
  providerDiagnostic
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { AgentSessionStartFailure } from '../../../native-chat/agent-session-wire/startup/structured-agent-session-start-failure'

export function createAcpSessionOpener(
  launch: AcpStructuredLaunch,
  connection: AcpStructuredConnection,
  acceptSession: (accepted: AcpSessionStarted) => void,
  launchedAtMs: number
): (cwd: string, options: AcpSessionStartOptions) => Promise<AcpSessionStarted> {
  return (cwd, options) =>
    withAcpSessionOpen(launch, cwd, () =>
      startAcpSessionClassified(connection, options, acceptSession, launch, launchedAtMs)
    )
}

export function assertAcpOpenModelList(
  spec: Pick<AcpStructuredLaunch['spec'], 'agent' | 'dialect'>,
  kept: boolean,
  options: Pick<AcpStructuredOptions, 'read'>
): void {
  if (!kept && spec.dialect.needsModelList && options.read().models.length === 0) {
    // A fresh agy usually lists them (#79101).
    const replayOnce = spec.agent === 'antigravity' ? 'acp-empty-model-list' : undefined
    throw new AgentSessionStartFailure(
      new Error(`${spec.agent} listed no models`),
      replayOnce ? 'safe' : 'never',
      agentSessionFailureFact('startFailed', {
        detail: spec.dialect.emptyModelListMessage
          ? providerDiagnostic(spec.dialect.emptyModelListMessage, 'person')
          : undefined
      }),
      replayOnce
    )
  }
}

export async function applyAcpStartPermissionMode(input: {
  spec: AcpStructuredLaunch['spec']
  connection: AcpStructuredConnection
  child: Pick<AcpStructuredChild, 'permissionModes'>
  permissionMode: StructuredAgentSessionAcquireInput['permissionMode']
  options: AcpStructuredOptions
  started: AcpSessionStarted
  agentName: string
  assertStarting: () => void
}): Promise<void> {
  const { spec, connection, child, permissionMode, options, started, agentName, assertStarting } =
    input
  const mode = spec.permissionModeConfig
  // A kept agent runs with the mode it had; a mid-turn change could be refused and end it.
  if (!mode || permissionMode === 'own' || connection.kept) {
    return
  }
  // Fail startup rather than silently use a different permission mode.
  const wanted = permissionMode ?? 'ask'
  const requested = child.permissionModes?.[wanted]
  if (requested === undefined) {
    throw new Error(`${agentName} on this host cannot run in the ${wanted} permission mode`)
  }
  const configId = options.modeConfigId()
  const current = (configOptions: typeof options.configOptions) =>
    configOptions.find((option) => option.id === configId)?.currentValue
  // A reopen already enforcing the mode needs no write, which an agent mid-turn can refuse.
  const enforced =
    started.kind !== 'new' &&
    mode.reopenReportsEnforcedMode === true &&
    current(options.configOptions) === requested
  if (!enforced) {
    await connection.setConfigOption(configId, requested, undefined, ({ configOptions }) => {
      assertStarting()
      if (current(configOptions) !== requested) {
        throw new Error('Permission mode could not be confirmed')
      }
      options.adoptConfigOptions(configOptions)
    })
    assertStarting()
  }
}
