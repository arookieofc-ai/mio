import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import type {
  GitHubPRFileContents as SharedGitHubPRFileContents,
  GitHubPRReviewSummary
} from '../../../src/shared/github/pull-requests/pull-request-types'
import type { GitHubWorkItem as SharedGitHubWorkItem } from '../../../src/shared/github/work-items/work-item-types'
import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../src/shared/github/repositories/repository-identity'
import type {
  GitLabTodo as SharedGitLabTodo,
  GitLabWorkItem as SharedGitLabWorkItem
} from '../../../src/shared/gitlab/gitlab-types'
import type { LinearIssueSummary } from '../../../src/shared/linear/agent-result-types'
import type { LinearProjectSummary } from '../../../src/shared/linear/project-types'
import type {
  LinearTeam as SharedLinearTeam,
  LinearWorkflowState
} from '../../../src/shared/linear/workspace-types'
import type { IssueSourcePreference } from '../../../src/shared/repository/repo-types'
import type { GitPushTarget as SharedGitPushTarget } from '../../../src/shared/worktree/types'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

export type {
  GitHubPRReviewSummary,
  PRMergeableState as GitHubPRMergeableState
} from '../../../src/shared/github/pull-requests/pull-request-types'
export type { IssueSourcePreference } from '../../../src/shared/repository/repo-types'
export type { SetupDecision } from '../../../src/shared/worktree/create-types'
export type { SetupRunPolicy } from '../../../src/shared/workspace-setup/mio-yaml-hook-types'

export type RepoSummary = {
  id: string
  displayName: string
  path: string
  badgeColor?: string
  kind?: 'git' | 'folder'
  connectionId?: string | null
  executionHostId?: ExecutionHostId | null
  issueSourcePreference?: IssueSourcePreference
  upstream?: { owner: string; repo: string; host?: string } | null
  hiddenAt?: number
}

export type GitHubWorkItem = Omit<
  SharedGitHubWorkItem,
  | 'authorAvatarUrl'
  | 'apiHost'
  | 'commentCount'
  | 'repoHostId'
  | 'reviewDecision'
  | 'reviewRequests'
  | 'assignees'
  | 'mergeMethodSettings'
  | 'maintainerCanModify'
> & {
  repoName: string
  // Older paired hosts can omit reviewer profile fields or report an unfamiliar decision.
  reviewDecision?: string | null
  reviewRequests?: GitHubAssignableUser[]
}

export type GitHubAssignableUser = {
  login: string
  name?: string | null
  avatarUrl?: string | null
}

export type GitHubPRReviewerRow = GitHubAssignableUser & { stateLabel: string }

export type GitHubRepoSources = {
  issues: GitHubOwnerRepo | null
  prs: GitHubOwnerRepo | null
  upstreamCandidate: GitHubOwnerRepo | null
}

export type TasksSupportState =
  | { kind: 'unknown'; client: RpcClient | null }
  | { kind: 'supported'; client: RpcClient }
  | { kind: 'unsupported'; client: RpcClient }

export type GitLabWorkItem = Omit<SharedGitLabWorkItem, 'repoHostId'> & {
  repoName: string
}

// Require only unguarded reader fields; optional host fields retain consumer fallbacks.
export type GitLabTodo = Pick<
  SharedGitLabTodo,
  'id' | 'actionName' | 'targetUrl' | 'projectPath' | 'updatedAt'
> &
  Partial<Pick<SharedGitLabTodo, 'targetIid' | 'targetTitle' | 'authorUsername' | 'state'>> & {
    targetType?: string
  }

export type GitPushTarget = Pick<SharedGitPushTarget, 'remoteName' | 'branchName' | 'remoteUrl'>

export type LinearProject = Pick<LinearProjectSummary, 'id' | 'name' | 'url' | 'color'>

export type LinearIssueChild = Pick<LinearIssueSummary, 'id' | 'identifier' | 'title' | 'url'>

export type LinearState = Pick<LinearWorkflowState, 'id' | 'name' | 'type'> &
  Partial<Pick<LinearWorkflowState, 'color'>>

export type LinearTeam = Omit<SharedLinearTeam, 'url'>

export type DetailComment = {
  id: string | number
  author?: string
  authorAvatarUrl?: string
  user?: { displayName?: string }
  isBot?: boolean
  // True when the host's gh/glab account wrote it; older hosts send it only for GitHub GraphQL reads.
  viewerDidAuthor?: boolean
  body: string
  createdAt?: string
  url?: string
  // Preserve provider tokens: GitHub sends +1/-1/etc.; GitLab may omit content. The legacy emoji map is not the wire vocabulary.
  reactions?: Array<{
    content?: string
    count: number
  }>
  path?: string
  line?: number
  startLine?: number
  threadId?: string
  isResolved?: boolean
}

// Unknown viewed states must reach equality checks unchanged; status stays closed because it round-trips to host validation.
export type GitHubDetailFile = {
  path: string
  oldPath?: string
  status?: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged'
  additions?: number
  deletions?: number
  isBinary?: boolean
  viewerViewedState?: string
}

export type GitHubDetailCheck = {
  name: string
  status: string
  conclusion?: string | null
  url?: string | null
}

// Consumers guard every field; too-large flags are absent when a side was not skipped.
export type GitHubPRFileContents = Partial<SharedGitHubPRFileContents>

export type DetailPayload =
  | {
      provider: 'github'
      targetKey?: string
      body: string
      comments: DetailComment[]
      labels: string[]
      assignees: string[]
      reviewDecision?: string | null
      reviewRequests: GitHubAssignableUser[]
      latestReviews: GitHubPRReviewSummary[]
      headSha?: string
      baseSha?: string
      pullRequestId?: string
      checks: GitHubDetailCheck[]
      files: GitHubDetailFile[]
    }
  | {
      provider: 'gitlab'
      body: string
      comments: DetailComment[]
      labels: string[]
      assignees: string[]
      pipelineJobs: {
        id?: number
        name: string
        stage: string
        status: string
        allowFailure?: boolean
        webUrl?: string | null
        duration?: number | null
      }[]
    }
  | {
      provider: 'linear'
      description: string
      comments: DetailComment[]
      labels: string[]
      assignee?: string
      project?: LinearProject
      children: LinearIssueChild[]
    }
  | {
      provider: 'jira'
      description: string
      comments: DetailComment[]
      labels: string[]
      assignee?: string
      projectName: string
      issueTypeName: string
      priorityName?: string
    }

export function detailPayloadBody(payload: DetailPayload): string {
  return payload.provider === 'linear' || payload.provider === 'jira'
    ? payload.description
    : payload.body
}
