import { deferredRpc } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { linearTeamsSchema } from '../item-detail/task-item-detail-reply-schema'
import {
  githubWorkItemCountSchema,
  gitlabTodoListSchema,
  linearAccountConnectedSchema,
  linearAccountStatusSchema,
  taskRepoPreferenceWrittenSchema
} from './task-list-reply-schema'

// Reuse Smart-picker search operations; list reads need the same methods and acceptance policy.

// Hydration requires Linear workspace identity; the runtime’s advisory probe may instead skip refusal.
export const linearAccountStatusRead = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.account-status',
  method: 'linear.status',
  read: rpcResultVariant('linear-account-status', linearAccountStatusSchema)
})

// Hydration requires team selection data; the composer’s same-method picker may degrade to empty.
export const linearWorkspaceTeamListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.workspace-team-list',
  method: 'linear.listTeams',
  read: rpcResultVariant('linear-teams', linearTeamsSchema)
})

export const githubWorkItemCountRead = deferredRpc.requireResultOrThrowMessage({
  name: 'github.work-item-count',
  method: 'github.countWorkItems',
  read: rpcResultVariant('github-work-item-count', githubWorkItemCountSchema)
})

export const gitlabTodoListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'gitlab.todo-list',
  method: 'gitlab.todos',
  read: rpcResultVariant('gitlab-todos', gitlabTodoListSchema)
})

// Accepted Linear connection replies may still fail in-band.
export const linearAccountConnect = deferredRpc.requireResultOrThrowMessage({
  name: 'linear.connect-account',
  method: 'linear.connect',
  read: rpcResultVariant('linear-account-connected', linearAccountConnectedSchema)
})

// Reload the repo list after preference writes; only acceptance is consumed, not the payload.
export const taskRepoPreferenceWrite = deferredRpc.requireResultOrThrowMessage({
  name: 'repo.update-issue-source',
  method: 'repo.update',
  read: rpcResultVariant('repo-updated', taskRepoPreferenceWrittenSchema)
})
