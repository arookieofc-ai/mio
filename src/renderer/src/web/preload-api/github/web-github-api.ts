import { callGitHubTargetOperation } from '@/lib/work-items/github/github-work-item-target-request'
import { addWebPRReviewComment } from '@/runtime/repository-github/github-pr-review-comment-client'
import { requireActiveEnvironment } from '../../runtime/client/web-runtime-session'
import { requireGitHubWorkItemTargetDetails } from '../../../../../shared/github/work-items/work-item-target'
import { shouldAcceptMergedFallbackPR } from '../../../../../shared/github/pull-requests/refresh/pr-branch-fallback-rule'
import { normalizeGitHubPRForBranchOutcome } from '../../../../../shared/github/pull-requests/refresh/pull-request-for-branch-outcome'
import { isPRRevalidationOnly } from '../../../../../shared/github/pull-requests/refresh/pull-request-refresh-types'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import {
  GITHUB_MARK_PR_DRAFT_RUNTIME_CAPABILITY,
  GITHUB_MARK_PR_DRAFT_UPDATE_REQUIRED_MESSAGE,
  GITHUB_MARK_PR_READY_RUNTIME_CAPABILITY,
  GITHUB_MARK_PR_READY_UPDATE_REQUIRED_MESSAGE
} from '../../../../../shared/source-control/runtime/source-control-runtime-capabilities'
import { translate } from '@/i18n/i18n'
import {
  GITHUB_WEB_RPC_METHODS,
  type WebGitHubRouteKey,
  type WebGitHubRuntimeMethod
} from './web-github-routes'
import { createGitHubNotificationsApi } from './web-github-notifications-api'
import { readWebGitHubPRCommitFiles } from './web-github-pr-commit-files'
import { submitWebGitHubPRReview } from './web-github-pr-review-submission'

import { mapRepoPathArg } from '@/runtime/source-control/forge/runtime-repo-selector-params'
import { callRuntimeResult, getRemoteRuntimeStatus } from '../../runtime/client/web-runtime-calls'
import { noopUnsubscribe } from '../web-storage'

export type WebGitHubApi = NonNullable<PreloadApi['gh']>

export type WebGitHubResult<K extends keyof WebGitHubApi> = Awaited<ReturnType<WebGitHubApi[K]>>

export function createGitHubApi(): WebGitHubApi {
  const route = <Result>(method: WebGitHubRuntimeMethod, args?: unknown): Promise<Result> =>
    callRuntimeResult<Result>(method, mapRepoPathArg(args))
  const forward =
    <K extends WebGitHubRouteKey>(key: K) =>
    (args?: Parameters<WebGitHubApi[K]>[0]) =>
      route<WebGitHubResult<K>>(GITHUB_WEB_RPC_METHODS[key], args)

  const readBranch = async (args: unknown) => {
    const reply = await route<WebGitHubResult<'refreshPRNow'> | WebGitHubResult<'prForBranch'>>(
      GITHUB_WEB_RPC_METHODS.prForBranch,
      args
    )
    return isPRRevalidationOnly(reply) ? reply : normalizeGitHubPRForBranchOutcome(reply)
  }
  const githubApi = {
    ...createGitHubNotificationsApi(),
    viewer: () => Promise.resolve(null),
    repoSlug: forward('repoSlug'),
    repoUpstream: forward('repoUpstream'),
    prForBranch: async ({ wakeWslDistro: _wake, ...args }) => {
      const result = await readBranch(args)
      return 'kind' in result && result.kind === 'found' ? result.pr : null
    },
    refreshPRNow: ({ candidate, reason, userRefresh }) => {
      const acceptMergedFallbackPR = shouldAcceptMergedFallbackPR(candidate)
      return readBranch({
        repoPath: candidate.repoPath,
        repoId: candidate.repoId,
        branch: candidate.branch,
        linkedPRNumber: candidate.linkedPRNumber ?? null,
        ...(candidate.linkedPRUrl ? { linkedPRUrl: candidate.linkedPRUrl } : {}),
        fallbackPRNumber: candidate.fallbackPRNumber ?? null,
        currentHeadOid: candidate.currentHeadOid ?? null,
        ...(reason ? { reason } : {}),
        ...(userRefresh === true ? { userRefresh: true } : {}),
        ...(acceptMergedFallbackPR ? { acceptMergedFallbackPR: true } : {})
      })
    },
    enqueuePRRefresh: () => Promise.resolve(false),
    reportVisiblePRRefreshCandidates: () => Promise.resolve(false),
    onPRRefreshEvent: () => noopUnsubscribe,
    issue: forward('issue'),
    workItem: forward('workItem'),
    workItemByOwnerRepo: ({ repo: ownerRepo, ...args }) =>
      route<WebGitHubResult<'workItemByOwnerRepo'>>(GITHUB_WEB_RPC_METHODS.workItemByOwnerRepo, {
        ...args,
        ownerRepo
      }),
    workItemDetails: async ({ ownerRepo, canonical = false, expectedGhAccount, ...args }) => {
      const details = await callGitHubTargetOperation<WebGitHubResult<'workItemDetails'>>({
        target: { kind: 'environment', environmentId: requireActiveEnvironment().id },
        ownerRepo,
        expectedGhAccount,
        canonical,
        read: true,
        method: GITHUB_WEB_RPC_METHODS.workItemDetails,
        params: { ...args, repo: args.repoId ? `id:${args.repoId}` : args.repoPath },
        local: (exact) => route(GITHUB_WEB_RPC_METHODS.workItemDetails, { ...args, ...exact })
      })
      return ownerRepo && args.type
        ? requireGitHubWorkItemTargetDetails(details, {
            repository: ownerRepo,
            type: args.type,
            number: args.number
          })
        : details
    },
    notifyWorkItemMutated: () => Promise.resolve(false),
    prCommitFiles: readWebGitHubPRCommitFiles,
    prFileContents: forward('prFileContents'),
    listIssues: forward('listIssues'),
    createIssue: forward('createIssue'),
    countWorkItems: forward('countWorkItems'),
    listWorkItems: forward('listWorkItems'),
    prChecks: forward('prChecks'),
    prCheckDetails: forward('prCheckDetails'),
    rerunPRChecks: forward('rerunPRChecks'),
    prComments: forward('prComments'),
    setPRCommentReaction: forward('setPRCommentReaction'),
    resolveReviewThread: forward('resolveReviewThread'),
    setPRFileViewed: ({ expectedGhAccount, ...args }) =>
      expectedGhAccount === undefined
        ? route<WebGitHubResult<'setPRFileViewed'>>(GITHUB_WEB_RPC_METHODS.setPRFileViewed, args)
        : callGitHubTargetOperation<WebGitHubResult<'setPRFileViewed'>>({
            target: { kind: 'environment', environmentId: requireActiveEnvironment().id },
            expectedGhAccount,
            method: GITHUB_WEB_RPC_METHODS.setPRFileViewed,
            params: { ...args, repo: args.repoId ? `id:${args.repoId}` : args.repoPath },
            local: (exact) => route(GITHUB_WEB_RPC_METHODS.setPRFileViewed, { ...args, ...exact })
          }),
    updatePRTitle: forward('updatePRTitle'),
    mergePR: forward('mergePR'),
    markPRReadyForReview: async (args) => {
      const status = await getRemoteRuntimeStatus().catch(() => null)
      if (!status?.capabilities?.includes(GITHUB_MARK_PR_READY_RUNTIME_CAPABILITY)) {
        return { ok: false, error: GITHUB_MARK_PR_READY_UPDATE_REQUIRED_MESSAGE }
      }
      return route<WebGitHubResult<'markPRReadyForReview'>>(
        GITHUB_WEB_RPC_METHODS.markPRReadyForReview,
        args
      )
    },
    markPRDraft: async (args) => {
      const status = await getRemoteRuntimeStatus().catch(() => null)
      if (!status?.capabilities?.includes(GITHUB_MARK_PR_DRAFT_RUNTIME_CAPABILITY)) {
        return { ok: false, error: GITHUB_MARK_PR_DRAFT_UPDATE_REQUIRED_MESSAGE }
      }
      return route<WebGitHubResult<'markPRDraft'>>(GITHUB_WEB_RPC_METHODS.markPRDraft, args)
    },
    submitPRReview: submitWebGitHubPRReview,
    setPRAutoMerge: forward('setPRAutoMerge'),
    updatePRState: forward('updatePRState'),
    requestPRReviewers: forward('requestPRReviewers'),
    removePRReviewers: forward('removePRReviewers'),
    updateIssue: ({ ownerRepo, ...args }) =>
      callGitHubTargetOperation<WebGitHubResult<'updateIssue'>>({
        target: { kind: 'environment', environmentId: requireActiveEnvironment().id },
        ownerRepo,
        method: GITHUB_WEB_RPC_METHODS.updateIssue,
        params: { ...args, repo: args.repoId ? `id:${args.repoId}` : args.repoPath },
        local: (exact) => route(GITHUB_WEB_RPC_METHODS.updateIssue, { ...args, ...exact })
      }),
    addIssueComment: forward('addIssueComment'),
    addPRReviewCommentReply: forward('addPRReviewCommentReply'),
    addPRReviewComment: addWebPRReviewComment,
    listLabels: ({ ownerRepo, expectedGhAccount, ...args }) =>
      callGitHubTargetOperation<WebGitHubResult<'listLabels'>>({
        target: { kind: 'environment', environmentId: requireActiveEnvironment().id },
        ownerRepo,
        expectedGhAccount,
        method: GITHUB_WEB_RPC_METHODS.listLabels,
        params: { ...args, repo: args.repoId ? `id:${args.repoId}` : args.repoPath },
        local: (exact) => route(GITHUB_WEB_RPC_METHODS.listLabels, { ...args, ...exact })
      }),
    listAssignableUsers: ({ ownerRepo, expectedGhAccount, ...args }) =>
      callGitHubTargetOperation<WebGitHubResult<'listAssignableUsers'>>({
        target: { kind: 'environment', environmentId: requireActiveEnvironment().id },
        ownerRepo,
        expectedGhAccount,
        method: GITHUB_WEB_RPC_METHODS.listAssignableUsers,
        params: { ...args, repo: args.repoId ? `id:${args.repoId}` : args.repoPath },
        local: (exact) => route(GITHUB_WEB_RPC_METHODS.listAssignableUsers, { ...args, ...exact })
      }),
    onWorkItemMutated: () => noopUnsubscribe,
    checkMioStarred: () => Promise.resolve(null),
    starMio: () => Promise.resolve(false),
    rateLimit: forward('rateLimit'),
    listBindableAccounts: forward('listBindableAccounts'),
    validateAccountBinding: forward('validateAccountBinding'),
    diagnoseAuth: () =>
      Promise.resolve({
        ok: false,
        message: translate('auto.web.web.preload.api.31bfe8ae1a', 'Unavailable in the web client.')
      } as never),
    listAccessibleProjects: forward('listAccessibleProjects'),
    resolveProjectRef: forward('resolveProjectRef'),
    listProjectViews: forward('listProjectViews'),
    getProjectViewTable: forward('getProjectViewTable'),
    projectWorkItemDetailsBySlug: forward('projectWorkItemDetailsBySlug'),
    updateProjectItemField: forward('updateProjectItemField'),
    clearProjectItemField: forward('clearProjectItemField'),
    updateIssueBySlug: forward('updateIssueBySlug'),
    updatePullRequestBySlug: forward('updatePullRequestBySlug'),
    addIssueCommentBySlug: forward('addIssueCommentBySlug'),
    updateIssueCommentBySlug: forward('updateIssueCommentBySlug'),
    deleteIssueCommentBySlug: forward('deleteIssueCommentBySlug'),
    listLabelsBySlug: forward('listLabelsBySlug'),
    listAssignableUsersBySlug: forward('listAssignableUsersBySlug'),
    listIssueTypesBySlug: forward('listIssueTypesBySlug'),
    updateIssueTypeBySlug: forward('updateIssueTypeBySlug')
  } satisfies WebGitHubApi

  return githubApi
}
