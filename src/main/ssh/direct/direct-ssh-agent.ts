import { createHash } from 'node:crypto'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { signInEndpoint } from '../targets/ssh-target-identity'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { directConnection } from './direct-ssh-workspace'

export type DirectSshAgent = {
  id: string
  root: string
  project: string
  mode: 'remote' | 'magpie'
  localShell: boolean
  currentConnection: () => ReturnType<typeof directConnection>
  authorizeLocalShell: () => void
}

export function runsCodexOverSsh(id: string | null, agent: string): boolean {
  if (!id || agent !== 'codex') {
    return false
  }
  const mode = getSshTargetRegistryStore()?.getTarget(id)?.agentMode
  return mode === 'remote' || mode === 'magpie'
}

export function resolveDirectSshAgent(
  record: AgentSessionRecord,
  workspace: { id: string; root: string } | null,
  ownsWorkspace: () => boolean
): DirectSshAgent | undefined {
  const head = agentSessionProviderHandleChainHead(record.providerHandleChain)
  const target = workspace && getSshTargetRegistryStore()?.getTarget(workspace.id)
  const mode = target?.agentMode
  if (
    !workspace ||
    !target ||
    record.provider !== 'codex' ||
    (mode !== 'remote' && mode !== 'magpie')
  ) {
    if (head?.sshProject) {
      throw new Error(
        'This Codex chat belongs to an SSH server. Re-enable remote Codex on that server to resume.'
      )
    }
    return undefined
  }
  const { id, root } = workspace
  if (!root.startsWith('/') || root.includes('\0')) {
    throw new Error('Remote Codex requires a Linux or macOS SSH project.')
  }
  const connection = directConnection(id)
  const fingerprint = connection.getHostKeyFingerprint()
  const endpoint = signInEndpoint(target)
  const project = createHash('sha256')
    .update(JSON.stringify([id, target.generation, endpoint, fingerprint, root]))
    .digest('hex')
  if (head && head.sshProject !== project) {
    throw new Error(
      'This chat was created in a different execution environment. Restore its original SSH settings or start a new Codex chat.'
    )
  }
  const currentConnection = () => {
    const registered = getSshTargetRegistryStore()?.getTarget(id)
    const current = directConnection(id)
    const connected = current.getTarget()
    if (
      !registered ||
      registered.generation !== target.generation ||
      registered.agentMode !== mode ||
      signInEndpoint(registered) !== endpoint ||
      current !== connection ||
      connected.generation !== target.generation ||
      signInEndpoint(connected) !== endpoint ||
      current.getHostKeyFingerprint() !== fingerprint
    ) {
      throw new Error('SSH destination or account changed. Reconnect before continuing.')
    }
    return current
  }
  const localShell = target.allowLocalShell === true
  return {
    id,
    root,
    mode,
    project,
    localShell,
    currentConnection,
    authorizeLocalShell() {
      currentConnection()
      if (
        !localShell ||
        !getSshTargetRegistryStore()?.getTarget(id)?.allowLocalShell ||
        !ownsWorkspace()
      ) {
        throw new Error('Local Bash access has expired for this SSH chat.')
      }
    }
  }
}
