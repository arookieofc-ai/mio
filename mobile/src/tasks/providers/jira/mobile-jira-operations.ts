import { deferredRpc } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import {
  jiraCommentListSchema,
  jiraConnectionStatusSchema,
  jiraIssueListSchema,
  jiraIssueRowSchema
} from './jira-reply-schema'
import { taskMutationEnvelopeSchema } from '../../task-provider-entity-reply-schema'

/** The tracker host's own phone allowlist lacks jira.connect (an older server behind this desktop). */
export class JiraConnectRefusedError extends Error {}

// Accepted replies may still fail in-band with the host's message (bad token, bad site URL).
export const jiraAccountConnect = deferredRpc.requireResultOrThrowMessage({
  name: 'jira.connect-account',
  method: 'jira.connect',
  read: rpcResultVariant('jira-account-connected', taskMutationEnvelopeSchema)
})

const jiraStatusReader = rpcResultVariant('jira-status', jiraConnectionStatusSchema)

export const jiraConnectionStatusRead = deferredRpc.requireResultOrThrowMessage({
  name: 'jira.connection-status',
  method: 'jira.status',
  read: jiraStatusReader
})

export const jiraConnectionStatusProbe = deferredRpc.successOrSkip({
  name: 'jira.connection-status-or-skip',
  method: 'jira.status',
  read: jiraStatusReader
})

const jiraIssueListReader = rpcResultVariant('jira-issues', jiraIssueListSchema)

export const jiraIssueListRead = deferredRpc.requireResultOrThrowMessage({
  name: 'jira.issue-list',
  method: 'jira.listIssues',
  read: jiraIssueListReader
})

export const jiraIssueSearchRead = deferredRpc.requireResultOrThrowMessage({
  name: 'jira.issue-search',
  method: 'jira.searchIssues',
  read: jiraIssueListReader
})

export const jiraIssueRead = deferredRpc.requireResultOrThrowMessage({
  name: 'jira.issue',
  method: 'jira.getIssue',
  read: rpcResultVariant('jira-issue', jiraIssueRowSchema)
})

export const jiraIssueCommentsRead = deferredRpc.successOrSkip({
  name: 'jira.issue-comments-or-skip',
  method: 'jira.issueComments',
  read: rpcResultVariant('jira-comments', jiraCommentListSchema)
})
