import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { SlugRepo } from './github-repo-target-params'
import { OptionalString, requiredString } from '../rpc-param-primitives'
import { IssueUpdate } from './github-issue-update-params'

const extendSlugRepo = lazyZodExtender(() => SlugRepo)

export const SlugAssignableUsers = extendSlugRepo(() => ({
  seedLogins: z.array(z.string()).optional()
}))

export const ProjectOwnerType = lazyZodSchema(() => z.enum(['organization', 'user']))

export const ProjectViews = lazyZodObject(() => ({
  owner: requiredString('Missing owner'),
  // Preserve Enterprise host through Zod parsing so gh requests target the correct host.
  host: OptionalString,
  ownerType: ProjectOwnerType,
  projectNumber: z.number().int().positive()
}))

export const ProjectViewTable = lazyZodSchema(() =>
  ProjectViews.extend({
    viewId: OptionalString,
    viewNumber: z.number().int().positive().optional(),
    viewName: OptionalString,
    queryOverride: OptionalString
  })
)

const SlugWorkItem = extendSlugRepo(() => ({
  number: z.number().int().positive()
}))

const extendSlugWorkItem = lazyZodExtender(() => SlugWorkItem)

export const ProjectWorkItemDetailsBySlug = extendSlugWorkItem(() => ({
  type: z.enum(['issue', 'pr'])
}))

export const ProjectRef = lazyZodObject(() => ({
  input: requiredString('Missing project reference'),
  host: OptionalString
}))

export const ClearProjectItemField = lazyZodObject(() => ({
  projectId: requiredString('Missing project ID'),
  host: OptionalString,
  itemId: requiredString('Missing item ID'),
  fieldId: requiredString('Missing field ID')
}))

export const ProjectItemField = lazyZodSchema(() =>
  ClearProjectItemField.extend({
    value: z.any()
  })
)

export const SlugIssueUpdate = extendSlugWorkItem(() => ({
  updates: IssueUpdate
}))

export const SlugPullRequestUpdate = extendSlugWorkItem(() => ({
  updates: z.object({
    state: z.enum(['open', 'closed']).optional(),
    title: OptionalString,
    body: OptionalString
  })
}))

export const SlugIssueTypeUpdate = extendSlugWorkItem(() => ({
  issueTypeId: z.string().nullable()
}))

export const SlugIssueComment = extendSlugWorkItem(() => ({
  body: requiredString('Comment body required')
}))

export const SlugIssueCommentDelete = extendSlugRepo(() => ({
  commentId: z.number().int().positive()
}))

export const SlugIssueCommentEdit = lazyZodSchema(() =>
  SlugIssueCommentDelete.extend({
    body: requiredString('Comment body required')
  })
)

export const GithubProjectListAccessibleParams = lazyZodObject(() => ({ host: OptionalString }))
