import { getRegisteredSshState } from '../../../../ssh/targets/ssh-target-registry'
import { isManagedMiodSshTarget } from '../../../../ssh/targets/ssh-target-runtime-ownership'
import type {
  SshTarget as SshTargetRecord,
  SshTargetSummary
} from '../../../../../shared/remote-runtime/ssh/ssh-types'
import { isRemoteCliControlAllowed } from '../../../../../shared/remote-runtime/ssh/ssh-remote-cli-control'
import type {
  SshEditableTarget,
  SshEditableTargetField,
  SshEditableTargetInput
} from '../../../../../shared/remote-runtime/ssh/ssh-target-management'

// Keep generation optional so older server rows still key by target id.
export function toSshTargetSummary(
  target: SshTargetRecord
): SshTargetSummary & Pick<SshEditableTarget, 'managedServer'> {
  const { id, label, generation } = target
  const state = getRegisteredSshState(id)
  const remotePlatform = state?.remotePlatform
  return {
    id,
    label,
    ...(generation === undefined ? {} : { generation }),
    connected: state?.status === 'connected',
    ...(state?.status === undefined ? {} : { connectionStatus: state.status }),
    ...(remotePlatform === undefined ? {} : { remotePlatform }),
    ...(isManagedMiodSshTarget(target) ? { managedServer: true as const } : {})
  }
}

// Allowlist editable fields so new/stray SshTarget keys cannot leak to paired clients; satisfies enforces parity.
export function pickSshEditableFields(source: SshEditableTargetInput): SshEditableTargetInput {
  return {
    label: source.label,
    configHost: source.configHost,
    host: source.host,
    port: source.port,
    username: source.username,
    identityFile: source.identityFile,
    identityAgent: source.identityAgent,
    identitiesOnly: source.identitiesOnly,
    gssapiAuthentication: source.gssapiAuthentication,
    proxyCommand: source.proxyCommand,
    jumpHost: source.jumpHost,
    relayGracePeriodSeconds: source.relayGracePeriodSeconds,
    systemSshConnectionReuse: source.systemSshConnectionReuse,
    systemSshProxyConnectionReuse: source.systemSshProxyConnectionReuse,
    reconnectOnLaunch: source.reconnectOnLaunch,
    remoteRuntime: source.remoteRuntime,
    agentMode: source.agentMode,
    allowLocalShell: source.allowLocalShell,
    allowRemoteCliControl: source.allowRemoteCliControl
  } satisfies Record<SshEditableTargetField, unknown>
}

// Send/save an explicit boolean for clients predating the default flip, which read omission as off.
export function withExplicitRemoteCliControl(
  input: SshEditableTargetInput
): SshEditableTargetInput {
  return { ...input, allowRemoteCliControl: input.allowRemoteCliControl ?? false }
}

export function toSshEditableTarget(target: SshTargetRecord): SshEditableTarget {
  return {
    ...pickSshEditableFields(target),
    allowRemoteCliControl: isRemoteCliControlAllowed(target),
    ...toSshTargetSummary(target),
    ...(target.source === undefined ? {} : { source: target.source }),
    ...(isManagedMiodSshTarget(target) ? { managedServer: true as const } : {})
  }
}
