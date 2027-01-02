// Keep Project request payloads separate from ProjectV2 domain shapes so renderer domain imports do not pull IPC arguments.
import type { GitHubProjectFieldMutationValue, GitHubProjectOwnerType } from './project-types'
import type { GitHubIssueUpdate } from '../../work-items/issue-mutation-types'
import type { GitHubRepositoryIdentity } from '../repositories/repository-identity'

/** Set by a click: it may start the stopped WSL distro gh lives in (E9). Loads that also run
 * unprompted (mount effects, restore) leave it unset. Local IPC only. */
export type WakeWslDistroArg = { wakeWslDistro?: boolean }

type ProjectTarget = {
  owner: string
  ownerType: GitHubProjectOwnerType
  projectNumber: number
  /** GitHub host (e.g. GHES); absent means github.com. */
  host?: string
}

export type GetProjectViewTableArgs = ProjectTarget & {
  /** View selection: viewId > viewNumber > viewName > first TABLE_LAYOUT. */
  viewId?: string
  viewNumber?: number
  viewName?: string
  /** Fetch-only GitHub search override; never mutates the saved view filter. Undefined uses the saved filter, while empty clears it and has a distinct cache key. */
  queryOverride?: string
}

type ProjectWorkItemTarget = WakeWslDistroArg &
  GitHubRepositoryIdentity & {
    number: number
  }

export type ProjectWorkItemDetailsBySlugArgs = ProjectWorkItemTarget & {
  type: 'issue' | 'pr'
}

export type UpdateProjectItemFieldArgs = ClearProjectItemFieldArgs & {
  value: GitHubProjectFieldMutationValue
}

export type ClearProjectItemFieldArgs = WakeWslDistroArg & {
  projectId: string
  host?: string
  itemId: string
  fieldId: string
}

export type UpdateIssueBySlugArgs = ProjectWorkItemTarget & {
  updates: GitHubIssueUpdate & { body?: string }
}

export type UpdatePullRequestBySlugArgs = ProjectWorkItemTarget & {
  updates: { title?: string; body?: string; state?: 'open' | 'closed' }
}

export type AddIssueCommentBySlugArgs = ProjectWorkItemTarget & {
  body: string
}

export type UpdateIssueCommentBySlugArgs = DeleteIssueCommentBySlugArgs & {
  body: string
}

export type DeleteIssueCommentBySlugArgs = WakeWslDistroArg &
  GitHubRepositoryIdentity & {
    commentId: number
  }

export type ListLabelsBySlugArgs = GitHubRepositoryIdentity

export type ListAssignableUsersBySlugArgs = GitHubRepositoryIdentity & {
  seedLogins?: string[]
}

export type ListIssueTypesBySlugArgs = GitHubRepositoryIdentity

export type UpdateIssueTypeBySlugArgs = ProjectWorkItemTarget & {
  /** null clears the issue type. */
  issueTypeId: string | null
}

export type ResolveProjectRefArgs = WakeWslDistroArg & {
  input: string
  host?: string
}

export type ListProjectViewsArgs = WakeWslDistroArg & ProjectTarget

export type ListAccessibleProjectsArgs = WakeWslDistroArg & {
  /** GitHub host (e.g. GHES); absent means gh's own default host. */
  host?: string
}
