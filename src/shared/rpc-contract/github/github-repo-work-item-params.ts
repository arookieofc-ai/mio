import { z } from 'zod'
import { GITHUB_WORK_ITEMS_BATCH_MAX } from '../../github/work-items/work-item-types'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalGhAccountExpectation, RepoSelector, SlugRepo } from './github-repo-target-params'
import {
  OptionalBoolean,
  OptionalFiniteNumber,
  OptionalString,
  requiredString
} from '../rpc-param-primitives'

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

export const WorkItemsList = extendRepoSelector(() => ({
  limit: OptionalFiniteNumber,
  query: OptionalString,
  page: z.number().int().positive().optional(),
  noCache: z.boolean().optional(),
  wakeWslDistro: OptionalBoolean
}))

export const WorkItemsListBatch = extendRepoSelector(() => ({
  limit: OptionalFiniteNumber,
  queries: z.array(z.string()).min(1).max(GITHUB_WORK_ITEMS_BATCH_MAX),
  page: z.number().int().positive().optional(),
  noCache: z.boolean().optional(),
  /** A Tasks Refresh, search or single-repo open, which may start a stopped WSL distro; older hosts drop it. */
  wakeWslDistro: OptionalBoolean
}))

export const IssuesList = extendRepoSelector(() => ({
  limit: OptionalFiniteNumber
}))

export const WorkItem = extendRepoSelector(() => ({
  number: z.number().int().positive(),
  type: z.enum(['issue', 'pr']).optional()
}))

export const WorkItemByOwnerRepo = extendRepoSelector(() => ({
  owner: requiredString('Missing owner'),
  ownerRepo: requiredString('Missing repo'),
  // Preserve Enterprise host through parsing for host-qualified gh requests.
  host: OptionalString,
  number: z.number().int().positive(),
  type: z.enum(['issue', 'pr']),
  // Older hosts strip it and answer with the full lookup.
  preview: z.boolean().optional()
}))

export const WorkItemDetails = lazyZodSchema(() =>
  WorkItem.extend({
    ownerRepo: SlugRepo.optional(),
    canonical: z.boolean().optional(),
    expectedGhAccount: OptionalGhAccountExpectation
  })
)

export const WorkItemsCount = extendRepoSelector(() => ({
  query: OptionalString,
  wakeWslDistro: OptionalBoolean
}))

export const RateLimit = lazyZodObject(() => ({
  force: z.boolean().optional()
}))
