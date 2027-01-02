import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { normalizeGhAccountBinding } from '../../github/accounts/account-binding'
import { OptionalBoolean, OptionalString, requiredString } from '../rpc-param-primitives'
import { OptionalExecutionHostId } from '../workspaces/worktree-params'

export const RepoSelector = lazyZodObject(() => ({
  repo: requiredString('Missing repo selector')
}))

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

/** `repo.show`: `repoHostId` narrows a repo id set up on several hosts; older hosts drop it. */
export const RepoShow = extendRepoSelector(() => ({ repoHostId: OptionalExecutionHostId }))

/** `repo.issueCommandRead`: `wakeWslDistro` marks a launch, which may start a stopped WSL distro; older hosts drop it. */
export const RepoIssueCommandRead = extendRepoSelector(() => ({ wakeWslDistro: OptionalBoolean }))

export const GitHubRepoIssueSource = lazyZodSchema(() =>
  RepoShow.extend({ preference: z.enum(['auto', 'origin', 'upstream']).optional() })
)

export const SlugRepo = lazyZodObject(() => ({
  owner: requiredString('Missing owner'),
  repo: requiredString('Missing repo'),
  // Preserve Enterprise host through parsing for host-qualified gh requests.
  host: OptionalString
}))

export const RepoWithGitHubTarget = extendRepoSelector(() => ({ ownerRepo: SlugRepo.optional() }))

export const OptionalGhAccountExpectation = lazyZodSchema(() =>
  z
    .unknown()
    .transform((value, ctx) => {
      if (value === undefined || value === null) {
        return value
      }
      const binding = normalizeGhAccountBinding(value)
      if (!binding) {
        ctx.addIssue({ code: 'custom', message: 'Invalid GitHub account expectation' })
        return z.NEVER
      }
      return binding
    })
    .optional()
)

export const RepoWithGitHubAccountExpectation = lazyZodSchema(() =>
  RepoWithGitHubTarget.extend({
    expectedGhAccount: OptionalGhAccountExpectation
  })
)

/** `github.listLabels`: `includeColors` requests `{ name, color }` entries; older hosts drop it and return `string[]`. */
export const RepoLabelsParams = lazyZodSchema(() =>
  RepoWithGitHubAccountExpectation.extend({
    includeColors: OptionalBoolean
  })
)
