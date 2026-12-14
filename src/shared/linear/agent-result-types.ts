import type {
  LinearErrorCode,
  LinearIncludeErrorCode,
  LinearIssueInclude,
  LinearIssueListFilter,
  LinearIssueTaskUpdateRequest
} from './agent-access'
import type { LinearInlineMedia } from './inline-media'
import type { LinearPriorityLabel } from './priority-label'
import type { LinearIssueActivityEntry } from './issue-activity'
import type { LinearIssueIdentity } from './issue-types'
import type { LinearProjectSummary } from './project-types'

export type LinearIssueSummary = LinearIssueIdentity & {
  description?: string | null
  state?: LinearNamedEntity | null
  team?: (LinearNamedEntity & { key?: string | null }) | null
  project?: LinearNamedEntity | null
  cycle?: LinearNamedEntity | null
  assignee?: LinearUserSummary | null
  labels: LinearNamedEntity[]
  priority?: number | null
  priorityLabel?: LinearPriorityLabel
  estimate?: number | null
  dueDate?: string | null
  branchName?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export type LinearNamedEntity = {
  id?: string | null
  name?: string | null
  color?: string | null
  type?: string | null
}

export type LinearUserSummary = {
  id?: string | null
  displayName?: string | null
  avatarUrl?: string | null
}

export type LinearIssueCommentNode = {
  id: string
  body: string
  bodyTruncated: boolean
  // Extract before truncation so media beyond the body cap survives.
  inlineMedia?: LinearInlineMedia[]
  createdAt?: string | null
  updatedAt?: string | null
  parentId?: string | null
  user?: LinearUserSummary | null
}

export type LinearIssueChildNode = LinearIssueSummary & {
  children?: LinearIssueChildNode[]
  mayHaveMore?: boolean
}

export type LinearIssueAttachment = {
  id: string
  title?: string | null
  url?: string | null
  source?: string | null
  subtitle?: string | null
  createdAt?: string | null
  metadataOnly: true
}

export type LinearIssueRelation = {
  id: string
  type?: string | null
  direction: 'outbound' | 'inbound'
  relationship: 'blocks' | 'blockedBy' | 'relatedTo' | 'duplicateOf' | 'duplicatedBy' | 'similar'
  relatedIssue?: LinearIssueIdentity | null
}

export type LinearCollectionMeta = {
  returned: number
  cap: number
  capReached: boolean
  hasMore?: boolean
  mayHaveMore?: boolean
}

export type LinearIssueContextResult = {
  issue: LinearIssueSummary
  comments?: LinearIssueCommentNode[]
  children?: LinearIssueChildNode[]
  attachments?: LinearIssueAttachment[]
  relations?: LinearIssueRelation[]
  activity?: LinearIssueActivityEntry[]
  inlineMedia?: LinearInlineMedia[]
  meta: {
    requested: {
      id?: string
      current: boolean
      workspaceId?: string
      include: Record<LinearIssueInclude, boolean>
      depth: number
    }
    resolved: {
      id: string
      identifier: string
      workspaceId: string
      workspaceName: string
      worktreeId?: string
      worktreePath?: string
    }
    partial: boolean
    includeErrors: {
      include: LinearIssueInclude
      code: LinearIncludeErrorCode
      message: string
    }[]
    sections: Partial<Record<LinearIssueInclude, LinearCollectionMeta>>
  }
}

export type LinearSearchIssueSummary = Pick<
  LinearIssueSummary,
  | 'id'
  | 'identifier'
  | 'title'
  | 'url'
  | 'state'
  | 'team'
  | 'project'
  | 'assignee'
  | 'priority'
  | 'priorityLabel'
  | 'estimate'
  | 'dueDate'
  | 'updatedAt'
> & {
  workspace: LinearWorkspaceCandidate
}

type LinearWorkspaceReadMeta = {
  workspaceId?: (string & {}) | 'all'
  returned: number
  partial: boolean
  workspaceErrors: LinearWorkspaceReadError[]
}

type LinearWorkspacePageMeta = LinearWorkspaceReadMeta & {
  limit: number | null
  hasMore: boolean
}

export type LinearSearchResult = {
  issues: LinearSearchIssueSummary[]
  truncated?: boolean
  meta: LinearWorkspaceReadMeta & {
    query: string
    limit: number
    /** Linear's match count before the limit; absent when any workspace could not report one. */
    total?: number
    limitReached: boolean
  }
}
export type LinearWorkspaceCandidate = {
  id: string
  name: string
}

export type LinearWorkspaceReadError = {
  workspace: LinearWorkspaceCandidate
  code: LinearErrorCode
  message: string
}

export type LinearWriteIssueRef = Pick<LinearIssueIdentity, 'id' | 'identifier' | 'url'>

export type LinearTeamSummary = {
  id: string
  name: string
  key: string
  url?: string
  workspace?: LinearWorkspaceCandidate
}

export type LinearTeamListResult = {
  teams: LinearTeamSummary[]
  meta: LinearWorkspaceReadMeta
}

export type LinearTeamMembersResult = {
  team: LinearTeamSummary
  members: LinearUserSummary[]
  meta: { workspaceId: string; returned: number }
}

export type LinearTeamStatesResult = {
  team: LinearTeamSummary
  states: (LinearNamedEntity & { id: string; name: string; position: number })[]
  meta: { workspaceId: string; returned: number }
}

export type LinearTeamLabelsResult = {
  team: LinearTeamSummary
  labels: (LinearNamedEntity & { id: string; name: string })[]
  meta: { workspaceId: string; returned: number }
}

export type LinearIssueListResult = {
  issues: LinearSearchIssueSummary[]
  truncated?: boolean
  meta: LinearWorkspacePageMeta & {
    filter: LinearIssueListFilter
    team?: LinearTeamSummary
  }
}

export type LinearAgentProjectSummary = Pick<
  LinearProjectSummary,
  'id' | 'name' | 'url' | 'workspaceId' | 'workspaceName' | 'teams'
>

export type LinearProjectListResult = {
  projects: LinearAgentProjectSummary[]
  truncated?: boolean
  meta: LinearWorkspacePageMeta & { query?: string }
}

export type LinearStatusSetResult = {
  issue: LinearWriteIssueRef
  state: { id: string; name: string; type: string }
  previousState: { id: string; name: string } | null
  meta: { workspaceId: string; alreadyInState: boolean }
}

type LinearIssueAttributeSnapshot = Partial<
  Pick<LinearIssueSummary, 'assignee' | 'priority' | 'estimate' | 'dueDate' | 'labels'>
>

export type LinearIssueTaskUpdateResult = {
  issue: LinearWriteIssueRef
  operation: LinearIssueTaskUpdateRequest['operation']
  previous: LinearIssueAttributeSnapshot
  current: LinearIssueAttributeSnapshot
  meta: { workspaceId: string; alreadySet: boolean }
}

export type LinearCommentAddResult = {
  comment: { id: string; url: string | null; parentId: string | null }
  issue: LinearWriteIssueRef
  meta: { workspaceId: string; bodyChars: number; writeId: string; deduplicated: boolean }
}

export type LinearAttachResult = {
  attachment: { id: string; title: string; url: string }
  issue: LinearWriteIssueRef
  meta: { workspaceId: string; writeId: string; deduplicated: boolean }
}

export type LinearCreateResult = {
  issue: LinearIssueIdentity &
    LinearIssueAttributeSnapshot & {
      team: { id: string; key: string; name: string }
      state: { id: string; name: string } | null
      parent: { id: string; identifier: string } | null
      project?: LinearNamedEntity | null
      labelIds?: string[] | null
    }
  meta: { workspaceId: string; writeId: string; deduplicated: boolean }
}

export type LinearSaveIssueResult = {
  issue: LinearCreateResult['issue']
  meta: {
    workspaceId: string
    created: boolean
    writeId?: string
    deduplicated?: boolean
  }
}
