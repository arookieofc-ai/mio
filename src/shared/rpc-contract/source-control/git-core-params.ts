import { GIT_CHECK_IGNORE_RPC_PATH_LIMIT } from '../../git/paths/git-check-ignore-stdio'
import { isGitHistoryRefName } from '../../git/history/git-history-revisions'
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalGitAdmissionTier } from './git-admission-tier-params'
import { CONFLICT_RESOLUTIONS } from '../../source-control/listing/source-control-entry-actions'
import { requiredString } from '../rpc-param-primitives'

export const WorktreeSelector = lazyZodSchema(() =>
  z.object({
    worktree: requiredString('Missing worktree selector')
  })
)

export const GitStatusParams = lazyZodSchema(() =>
  WorktreeSelector.extend({
    admissionTier: OptionalGitAdmissionTier,
    includeIgnored: z.boolean().optional(),
    includeLineStats: z.boolean().optional(),
    bypassEffectiveUpstreamNegativeCache: z.boolean().optional(),
    reuseLineStats: z.boolean().optional(),
    // Shape is re-validated host-side before it reaches a git argv.
    branchLineTotalMergeBase: z.string().optional(),
    /** A user act (switching here, Retry) that may start a stopped WSL distro (E9). */
    wakeWslDistro: z.boolean().optional()
  })
)

export const GitCheckIgnored = lazyZodSchema(() =>
  WorktreeSelector.extend({
    paths: z.array(z.string().min(1, 'Missing path')).max(GIT_CHECK_IGNORE_RPC_PATH_LIMIT)
  })
)

export const GitSubmoduleStatus = lazyZodSchema(() =>
  WorktreeSelector.extend({
    // A leading dash would make git treat the path as a flag.
    submodulePath: requiredString('Missing submodule path').refine(
      (value) => !value.startsWith('-'),
      'Submodule path must not start with -'
    ),
    // The Source Control row selects HEAD→index versus index→worktree gitlink ranges.
    area: z.enum(['staged', 'unstaged', 'untracked']).optional()
  })
)

export const GitFilePath = lazyZodSchema(() =>
  WorktreeSelector.extend({
    filePath: requiredString('Missing file path')
  })
)

export const GitResolveConflict = lazyZodSchema(() =>
  GitFilePath.extend({
    resolution: z.enum(CONFLICT_RESOLUTIONS)
  })
)

export const GitDiff = lazyZodSchema(() =>
  GitFilePath.extend({
    staged: z.boolean(),
    compareAgainstHead: z.boolean().optional(),
    oldPath: z.string().optional(),
    /** The user's open or Retry of the diff, which may start a stopped WSL distro; older hosts drop it. */
    wakeWslDistro: z.boolean().optional()
  })
)

// Hosts that predate knownHeadOid ignore it and resend the full blame.
export const GitBlame = lazyZodSchema(() =>
  GitFilePath.extend({
    knownHeadOid: z.string().optional()
  })
)

export const GitBaseRefParam = lazyZodSchema(() =>
  requiredString('Missing base ref').refine(
    (value) => !value.startsWith('-'),
    'Base ref must not start with -'
  )
)

export const GitBranchCompare = lazyZodSchema(() =>
  WorktreeSelector.extend({
    admissionTier: OptionalGitAdmissionTier,
    baseRef: GitBaseRefParam
  })
)

export const FullGitObjectId = lazyZodSchema(() =>
  z.string().regex(/^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/, 'Expected a full git object id')
)

export const GitObjectIdParam = lazyZodSchema(() =>
  z
    .unknown()
    .transform((value) => (typeof value === 'string' ? value : ''))
    .pipe(FullGitObjectId)
)

export const GitCommitCompare = lazyZodSchema(() =>
  WorktreeSelector.extend({ commitId: GitObjectIdParam })
)

export const GitSequencer = lazyZodSchema(() =>
  WorktreeSelector.extend({
    operation: z.enum(['cherry-pick', 'revert']),
    // Abort refuses unless the paused run is still the one Source Control showed.
    expectedRunIdentity: z.string().min(1).optional()
  })
)

export const GitAbortOperation = lazyZodSchema(() =>
  WorktreeSelector.extend({
    // Abort refuses unless the paused run is still the one Source Control showed.
    expectedRunIdentity: z.string().min(1).optional()
  })
)

export const GitCreateBranch = lazyZodSchema(() =>
  WorktreeSelector.extend({
    name: z.string().min(1),
    startPoint: FullGitObjectId
  })
)

export const GitCommitAction = lazyZodSchema(() =>
  WorktreeSelector.extend({ commitId: FullGitObjectId })
)

export const GitHistoryRefName = lazyZodSchema(() =>
  z.string().refine(isGitHistoryRefName, 'Expected full branch or tag ref names')
)

export const GitRefs = lazyZodSchema(() =>
  WorktreeSelector.extend({ query: z.string().max(1000).optional() })
)

export const GitHistory = lazyZodSchema(() =>
  WorktreeSelector.extend({
    limit: z.number().int().min(1).max(200).optional(),
    baseRef: z.string().nullable().optional(),
    branchOnly: z.boolean().optional(),
    branchListOnly: z.boolean().optional(),
    refs: z
      .union([z.literal('head'), z.literal('all'), z.array(GitHistoryRefName).max(1000)])
      .optional(),
    historyToken: z.string().max(100).optional(),
    skip: z.number().int().min(0).optional()
  })
)

export const GitBranchDiff = lazyZodSchema(() =>
  GitFilePath.extend({
    compare: z.object({
      baseRef: z.string().optional(),
      baseOid: FullGitObjectId.optional(),
      headOid: FullGitObjectId,
      mergeBase: FullGitObjectId
    }),
    oldPath: z.string().optional(),
    /** The user's open or Retry of the diff, which may start a stopped WSL distro; older hosts drop it. */
    wakeWslDistro: z.boolean().optional()
  })
)

export const GitCommitDiff = lazyZodSchema(() =>
  GitFilePath.extend({
    commitOid: FullGitObjectId,
    parentOid: FullGitObjectId.nullable().optional(),
    oldPath: z.string().optional(),
    /** The user's open or Retry of the diff, which may start a stopped WSL distro; older hosts drop it. */
    wakeWslDistro: z.boolean().optional()
  })
)

export const GitCommit = lazyZodSchema(() =>
  WorktreeSelector.extend({
    message: requiredString('Missing commit message')
  })
)
