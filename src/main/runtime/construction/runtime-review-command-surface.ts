import { bindCommandMethods } from './bind-runtime-command-methods'
import type { RuntimeGitHubIssueCommentCommands } from '../integrations/github/runtime-github-issue-comment-commands'
import type { RuntimeGitHubProjectCommands } from '../integrations/github/runtime-github-project-commands'
import type { RuntimeGitHubReviewMutationCommands } from '../integrations/github/runtime-github-review-mutation-commands'
import type { RuntimeGitHubReviewQueryCommands } from '../integrations/github/runtime-github-review-query-commands'
import type { RuntimeGitLabMutationCommands } from '../integrations/gitlab/runtime-gitlab-mutation-commands'
import type { RuntimeGitLabQueryCommands } from '../integrations/gitlab/runtime-gitlab-query-commands'

const GITLAB_QUERY_METHODS = [
  'listGitLabRepoWorkItems',
  'listGitLabRepoMRs',
  'listGitLabRepoIssues',
  'listGitLabRepoTodos',
  'diagnoseGitLabAuth',
  'getGitLabRateLimit',
  'listGitLabRepoLabels',
  'listGitLabRepoAssignableUsers',
  'getGitLabRepoWorkItemDetails',
  'getGitLabRepoWorkItemByPath'
] as const

const GITLAB_MUTATION_METHODS = [
  'createGitLabRepoIssue',
  'updateGitLabRepoIssue',
  'addGitLabRepoIssueComment',
  'addGitLabRepoMRComment',
  'addGitLabRepoMRInlineComment',
  'resolveGitLabRepoMRDiscussion',
  'getGitLabRepoJobTrace',
  'retryGitLabRepoJob',
  'mergeGitLabRepoMR',
  'updateGitLabRepoMRState',
  'updateGitLabRepoMR',
  'updateGitLabRepoMRReviewers',
  'markGitLabRepoTodoAsDone',
  'markAllGitLabRepoTodosAsDone'
] as const

const GITHUB_REVIEW_QUERY_METHODS = [
  'getRepoIssue',
  'getRepoPRChecks',
  'getRepoPRCheckDetails',
  'getRepoPRComments',
  'getRepoPRCommitFiles',
  'getRepoPRFileContents'
] as const

const GITHUB_REVIEW_MUTATION_METHODS = [
  'rerunRepoPRChecks',
  'setRepoPRCommentReaction',
  'resolveRepoReviewThread',
  'setRepoPRFileViewed',
  'updateRepoPRTitle',
  'updateRepoPRDetails',
  'mergeRepoPR',
  'setRepoPRAutoMerge',
  'markRepoPRReadyForReview',
  'markRepoPRDraft',
  'submitRepoPRReview',
  'updateRepoPRState',
  'requestRepoPRReviewers',
  'removeRepoPRReviewers'
] as const

const GITHUB_ISSUE_COMMENT_METHODS = [
  'createRepoIssue',
  'uploadGitHubAttachment',
  'updateRepoIssue',
  'addRepoIssueComment',
  'addRepoPRReviewComment',
  'addRepoPRReviewCommentReply'
] as const

type GitHubProjectName = Exclude<keyof RuntimeGitHubProjectCommands, 'constructor'>

export type RuntimeReviewCommandSurface = {} & Pick<
  RuntimeGitLabQueryCommands,
  (typeof GITLAB_QUERY_METHODS)[number]
> &
  Pick<RuntimeGitLabMutationCommands, (typeof GITLAB_MUTATION_METHODS)[number]> &
  Pick<RuntimeGitHubReviewQueryCommands, (typeof GITHUB_REVIEW_QUERY_METHODS)[number]> &
  Pick<RuntimeGitHubReviewMutationCommands, (typeof GITHUB_REVIEW_MUTATION_METHODS)[number]> &
  Pick<RuntimeGitHubIssueCommentCommands, (typeof GITHUB_ISSUE_COMMENT_METHODS)[number]> &
  Pick<RuntimeGitHubProjectCommands, GitHubProjectName>

type RuntimeReviewCommandOwners = {
  gitLabQueries: Pick<RuntimeGitLabQueryCommands, (typeof GITLAB_QUERY_METHODS)[number]>
  gitLabMutations: Pick<RuntimeGitLabMutationCommands, (typeof GITLAB_MUTATION_METHODS)[number]>
  gitHubReviewQueries: Pick<
    RuntimeGitHubReviewQueryCommands,
    (typeof GITHUB_REVIEW_QUERY_METHODS)[number]
  >
  gitHubReviewMutations: Pick<
    RuntimeGitHubReviewMutationCommands,
    (typeof GITHUB_REVIEW_MUTATION_METHODS)[number]
  >
  gitHubIssueComments: Pick<
    RuntimeGitHubIssueCommentCommands,
    (typeof GITHUB_ISSUE_COMMENT_METHODS)[number]
  >
  gitHubProjects: Pick<RuntimeGitHubProjectCommands, GitHubProjectName>
}

export function installRuntimeReviewCommandSurface(
  target: RuntimeReviewCommandSurface,
  owners: RuntimeReviewCommandOwners
): void {
  Object.assign(
    target,
    bindCommandMethods(owners.gitLabQueries, GITLAB_QUERY_METHODS),
    bindCommandMethods(owners.gitLabMutations, GITLAB_MUTATION_METHODS),
    bindCommandMethods(owners.gitHubReviewQueries, GITHUB_REVIEW_QUERY_METHODS),
    bindCommandMethods(owners.gitHubReviewMutations, GITHUB_REVIEW_MUTATION_METHODS),
    bindCommandMethods(owners.gitHubIssueComments, GITHUB_ISSUE_COMMENT_METHODS),
    owners.gitHubProjects
  )
}
