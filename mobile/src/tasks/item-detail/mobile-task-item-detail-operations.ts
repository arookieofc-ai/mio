import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import {
  githubAssignableUsersSchema,
  githubRepoLabelsSchema,
  githubWorkItemDetailSchema,
  gitlabWorkItemDetailSchema,
  linearIssueCommentsSchema,
  linearIssueSchema,
  linearTeamStatesSchema,
  linearTeamsSchema
} from './task-item-detail-reply-schema'

export const githubItemDetailRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-details',
  method: 'github.workItemDetails',
  read: rpcResultVariant('github-work-item-details', githubWorkItemDetailSchema)
})

export const gitlabItemDetailRead = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.work-item-details',
  method: 'gitlab.workItemDetails',
  read: rpcResultVariant('gitlab-work-item-details', gitlabWorkItemDetailSchema)
})

// Both consumers distinguish refused reads from accepted null, which means issue not found.
export const linearIssueRead = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.issue-detail',
  method: 'linear.getIssue',
  read: rpcResultVariant('linear-issue', linearIssueSchema)
})

// Comment reads are advisory; their refusal must not fail the readable issue in the same request group.
export const linearIssueCommentsRead = deferredRpc.successOrSkip({
  name: 'linear.issue-comments-or-skip',
  method: 'linear.issueComments',
  read: rpcResultVariant('linear-issue-comments', linearIssueCommentsSchema)
})

export const githubRepoLabelListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.repo-labels',
  method: 'github.listLabels',
  read: rpcResultVariant('github-labels', githubRepoLabelsSchema)
})

export const githubAssignableUserListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.assignable-users',
  method: 'github.listAssignableUsers',
  read: rpcResultVariant('github-assignable-users', githubAssignableUsersSchema)
})

// Workflow-state picker reads are advisory; refusal empties only the picker.
export const linearTeamStateListRead = deferredRpc.successOrSkip({
  name: 'linear.team-states-or-skip',
  method: 'linear.teamStates',
  read: rpcResultVariant('linear-team-states', linearTeamStatesSchema)
})

// Composer team reads may skip refusal; hydration requires the same data and must fail explicitly.
export const linearComposerTeamListRead = deferredRpc.successOrSkip({
  name: 'linear.composer-team-list-or-skip',
  method: 'linear.listTeams',
  read: rpcResultVariant('linear-teams', linearTeamsSchema)
})
