import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  detectedAgentIdsSchema,
  repoSetupHooksSchema,
  repoSparsePresetListSchema,
  repoSparsePresetSaveSchema,
  sshConnectionStateSchema
} from './workspace-source-reply-schema'

const sshConnectionStateReader = rpcResultVariant('ssh-connection-state', sshConnectionStateSchema)

export const sshRepoConnectRun = deferredRpc.requireResultOrThrowMessage({
  name: 'ssh.connect-repo',
  method: 'ssh.connect',
  read: sshConnectionStateReader
})

export const sshRepoStateRead = deferredRpc.requireResultOrThrowMessage({
  name: 'ssh.repo-state',
  method: 'ssh.getState',
  read: sshConnectionStateReader
})

// Agent detection is advisory; the runtime validates availability again before spawning.
export const remoteAgentDetectionRead = deferredRpc.successOrSkip({
  name: 'preflight.detect-remote-agents-or-skip',
  method: 'preflight.detectRemoteAgents',
  read: rpcResultVariant('detected-agent-ids', detectedAgentIdsSchema)
})

export const localAgentDetectionRead = deferredRpc.successOrSkip({
  name: 'preflight.detect-agents-or-skip',
  method: 'preflight.detectAgents',
  read: rpcResultVariant('detected-agent-ids', detectedAgentIdsSchema)
})

export const repoSetupHooksRead = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.setup-hooks',
  method: 'repo.hooks',
  read: rpcResultVariant('repo-hooks', repoSetupHooksSchema)
})

export const repoSparsePresetListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.sparse-preset-list',
  method: 'repo.sparsePresets',
  read: rpcResultVariant('sparse-presets', repoSparsePresetListSchema)
})

export const repoSparsePresetSaveRun = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.save-sparse-preset',
  method: 'repo.saveSparsePreset',
  read: rpcResultVariant('saved-sparse-preset', repoSparsePresetSaveSchema)
})
