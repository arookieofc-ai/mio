import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type { RpcMethodName } from '../../../../../shared/rpc-contract/rpc-params-catalog.generated'

export const GITLAB_WEB_RPC_METHODS = {
  diagnoseAuth: 'gitlab.diagnoseAuth',
  rateLimit: 'gitlab.rateLimit',
  listMRs: 'gitlab.listMRs',
  listWorkItems: 'gitlab.listWorkItems',
  listIssues: 'gitlab.listIssues',
  createIssue: 'gitlab.createIssue',
  updateIssue: 'gitlab.updateIssue',
  addIssueComment: 'gitlab.addIssueComment',
  listLabels: 'gitlab.listLabels',
  listAssignableUsers: 'gitlab.listAssignableUsers',
  todos: 'gitlab.todos',
  markTodoAsDone: 'gitlab.markTodoAsDone',
  markAllTodosAsDone: 'gitlab.markAllTodosAsDone',
  workItemDetails: 'gitlab.workItemDetails',
  closeMR: 'gitlab.updateMRState',
  reopenMR: 'gitlab.updateMRState',
  mergeMR: 'gitlab.mergeMR',
  updateMR: 'gitlab.updateMR',
  updateMRReviewers: 'gitlab.updateMRReviewers',
  addMRComment: 'gitlab.addMRComment',
  addMRInlineComment: 'gitlab.addMRInlineComment',
  resolveMRDiscussion: 'gitlab.resolveMRDiscussion',
  jobTrace: 'gitlab.jobTrace',
  retryJob: 'gitlab.retryJob',
  workItemByPath: 'gitlab.workItemByPath'
} as const satisfies Partial<
  Record<keyof NonNullable<PreloadApi['gl']>, Extract<RpcMethodName, `gitlab.${string}`>>
>

export type WebGitLabRouteKey = keyof typeof GITLAB_WEB_RPC_METHODS
export type WebGitLabRuntimeMethod = (typeof GITLAB_WEB_RPC_METHODS)[WebGitLabRouteKey]
