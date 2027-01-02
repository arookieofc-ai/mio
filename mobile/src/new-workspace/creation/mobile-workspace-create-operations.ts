import * as z from 'zod'
import {
  isAgentLaunchResult,
  type AgentLaunchResult
} from '../../../../src/shared/agent-launch/contracts/agent-launch-intent'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { connectionHostStatusRead } from '../../query/host-status-query'
import {
  agentLaunchCreateReceiptSchema,
  approvedSetupRunSchema,
  worktreeCreateReceiptSchema,
  worktreeHostedBaseSchema
} from './workspace-create-reply-schema'
import { taskRuntimeStatusSchema } from '../../tasks/screen-state/task-runtime-reply-schema'

// Replay receipts retain the full shared launch guard; create-time status shares the Tasks schema with different acceptance.

// Preserve the original delivery-unknown rejection so retries reuse clientMutationId after lost replies.
export const worktreeCreateRun = deferredRpc.requireResultOrThrowMessage({
  method: 'worktree.create',
  read: rpcResultVariant('created-worktree', worktreeCreateReceiptSchema)
})

// Launch-create shares the mutation id and lost-reply discipline with legacy worktree creation.
export const agentLaunchRun = deferredRpc.requireResultOrThrowMessage({
  method: 'agent.launch',
  read: rpcResultVariant('agent-launch-receipt', agentLaunchCreateReceiptSchema)
})

export const agentLaunchReplayRun = deferredRpc.requireResultOrThrowMessage({
  name: 'agent.launch-replay',
  method: 'agent.launchReplay',
  read: rpcResultVariant('agent-launch-receipt', z.custom<AgentLaunchResult>(isAgentLaunchResult))
})

export const worktreeRunApprovedSetupRun = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.run-approved-setup',
  method: 'worktree.runApprovedSetup',
  read: rpcResultVariant('approved-setup-run', approvedSetupRunSchema)
})

export const worktreePrBaseResolve = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.resolve-pr-base',
  method: 'worktree.resolvePrBase',
  read: rpcResultVariant('pr-start-point', worktreeHostedBaseSchema)
})

export const worktreeMrBaseResolve = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.resolve-mr-base',
  method: 'worktree.resolveMrBase',
  read: rpcResultVariant('mr-start-point', worktreeHostedBaseSchema)
})

// Create-time status is advisory and may skip refusal; Tasks hydration requires the same reply to succeed.
export const worktreeCreateCapabilityRead = connectionHostStatusRead(
  deferredRpc.successOrSkip({
    name: 'status.create-capabilities-or-skip',
    method: 'status.get',
    read: rpcResultVariant('runtime-status', taskRuntimeStatusSchema)
  })
)

// Warmup refusal only loses a speed-up, including on older hosts without the method.
export const worktreeCreateBasePrefetch = deferredRpc.successOrSkip({
  name: 'worktree.prefetch-create-base-or-skip',
  method: 'worktree.prefetchCreateBase',
  read: rpcResultVariant('create-base-prefetched', z.unknown())
})
