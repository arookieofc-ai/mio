import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import type { RpcCompatibleReader } from '../../../transport/rpc/rpc-operation-contract'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import type { MobileGitBranchCompareReply as MobileGitBranchCompareResult } from '../../branches/git-compare-reply-schema'
import { gitStatusProjectionReader } from '../../git/mobile-git-read-operations'
import {
  branchCompareProjectionSchema,
  reviewGitDiffSchema,
  reviewWorktreeMetadataSchema
} from './diff-review-reply-schema'

// PR context can fall back from refused status to compare headOid; the review screen instead requires status and reports refusal.
export const branchContextStatusRead = deferredRpc.successOrSkip({
  name: 'git.branch-context-status-or-skip',
  method: 'git.status',
  read: gitStatusProjectionReader
})

const branchCompareProjectionReader: RpcCompatibleReader<
  unknown,
  'normalized-branch-compare',
  MobileGitBranchCompareResult
> = rpcResultVariant('normalized-branch-compare', branchCompareProjectionSchema)

// Review needs normalized, validated compare data; the Changes reader intentionally preserves the host payload verbatim.
export const reviewBranchCompareRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.review-branch-compare',
  method: 'git.branchCompare',
  read: branchCompareProjectionReader
})

// Refusal only loses this context’s head-SHA fallback.
export const branchContextCompareRead = deferredRpc.successOrSkip({
  name: 'git.branch-context-compare-or-skip',
  method: 'git.branchCompare',
  read: branchCompareProjectionReader
})

// Read review notes separately: the summary projection discards them, and both projections are consumed in the same snapshot.
export const reviewWorktreeMetadataRead = deferredRpc.requireResultOrThrowMessage({
  name: 'worktree.review-metadata',
  method: 'worktree.show',
  read: rpcResultVariant('review-worktree-metadata', reviewWorktreeMetadataSchema)
})

const reviewDiffReader = rpcResultVariant('review-file-diff', reviewGitDiffSchema)

// Inspect diff_too_large before interpretation because it is a render mode.
export const reviewFileDiffRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.review-file-diff',
  method: 'git.diff',
  read: reviewDiffReader
})

// Review requires a closed text/binary/too-large result.
export const reviewBranchFileDiffRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.review-branch-file-diff',
  method: 'git.branchDiff',
  read: reviewDiffReader
})

export const reviewCommitFileDiffRead = deferredRpc.requireResultOrThrowMessage({
  name: 'git.review-commit-file-diff',
  method: 'git.commitDiff',
  read: reviewDiffReader
})
