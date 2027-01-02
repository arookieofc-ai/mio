import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { runtimeRepoListSchema } from './mobile-agent-detection-reply-schema'

export type MobileRuntimeRepoSummary = {
  id: string
  connectionId?: string | null
  executionHostId?: string | null
}

const repoListReader = rpcResultVariant('runtime-repo-list', runtimeRepoListSchema)

// Keep separate refusal policies: connection/agent loaders surface errors, while advisory probes and refreshes retain their previous state.
export const newTabRepoListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.list-for-new-tab',
  method: 'repo.list',
  read: repoListReader
})

export const nativeChatRepoListRead = deferredRpc.successOrSkip({
  name: 'repo.list-or-unreadable',
  method: 'repo.list',
  read: repoListReader
})
