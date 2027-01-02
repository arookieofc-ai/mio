import * as z from 'zod'
import { deferredRpc } from '../../transport/rpc/rpc-operation'
import type { RpcCompatibleReader } from '../../transport/rpc/rpc-operation-contract'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  gitBranchCompareResultSchema,
  gitCommitCompareResultSchema
} from '../branches/git-compare-reply-schema'
import { gitHistoryResultSchema } from '../history/git-history-reply-schema'
import { gitStatusHostPayloadSchema, gitStatusProjectionSchema } from './git-status-reply-schema'
import type { MobileGitStatusHostPayload as MobileGitStatusResult } from './git-status-reply-schema'

// Changes keeps the host payload; the normalized reader drops rows/nulls malformed status and would alter its display.
export const gitStatusHostPayloadRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.status-host-payload',
  method: 'git.status',
  read: rpcResultVariant('host-status-payload', gitStatusHostPayloadSchema)
})

// Unreadable projected status remains null for callers’ fallback paths.
export const gitStatusProjectionReader: RpcCompatibleReader<
  unknown,
  'normalized-status',
  MobileGitStatusResult | null
> = rpcResultVariant('normalized-status', gitStatusProjectionSchema)

export const gitStatusProjectionRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.status-normalized',
  method: 'git.status',
  read: gitStatusProjectionReader
})

export const gitHistoryRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.history-page',
  method: 'git.history',
  read: rpcResultVariant('history-page', gitHistoryResultSchema)
})

export const gitCommitCompareRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.commit-compare-entries',
  method: 'git.commitCompare',
  read: rpcResultVariant('commit-compare', gitCommitCompareResultSchema)
})

export const gitBranchCompareRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.branch-compare',
  method: 'git.branchCompare',
  read: rpcResultVariant('branch-compare', gitBranchCompareResultSchema)
})

// Older hosts refuse the method; the caller hides the menu item rather than failing.
export const gitRemoteCommitUrlRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.remote-commit-url',
  method: 'git.remoteCommitUrl',
  read: rpcResultVariant('remote-commit-url', z.string().nullable())
})
