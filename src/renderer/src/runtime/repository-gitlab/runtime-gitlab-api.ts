import type { PreloadApi } from '../../../../shared/desktop-api/api-types'
import {
  GITLAB_MR_INVOLVEMENT_RUNTIME_CAPABILITY,
  GITLAB_MR_INVOLVEMENT_UPDATE_REQUIRED_MESSAGE,
  GITLAB_READY_FOR_REVIEW_RUNTIME_CAPABILITY,
  GITLAB_READY_FOR_REVIEW_UPDATE_REQUIRED_MESSAGE,
  GITLAB_TODOS_MANAGEMENT_RUNTIME_CAPABILITY,
  GITLAB_TODOS_MANAGEMENT_UPDATE_REQUIRED_MESSAGE
} from '../../../../shared/source-control/runtime/source-control-runtime-capabilities'
import type { RuntimeCapability } from '../../../../shared/remote-runtime/protocol/protocol-version'
import {
  GITLAB_WEB_RPC_METHODS,
  type WebGitLabRouteKey,
  type WebGitLabRuntimeMethod
} from '@/web/preload-api/gitlab/web-gitlab-routes'
import { mapRepoPathArg } from '../source-control/forge/runtime-repo-selector-params'
import { hasRuntimeRpcErrorCode } from '../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'

export type GitLabApi = NonNullable<PreloadApi['gl']>

type GitLabApiResult<K extends keyof GitLabApi> = Awaited<ReturnType<GitLabApi[K]>>

/** Thrown by a transport whose runtime answered that it lacks a call's required capability. */
export class RuntimeCapabilityMissingError extends Error {}

export type RuntimeGitLabTransport = {
  // A required capability is checked on the same runtime that then serves the call.
  call: <Result>(
    method: WebGitLabRuntimeMethod,
    params?: unknown,
    options?: { requiredCapability?: RuntimeCapability }
  ) => Promise<Result>
  supportsCapability: (capability: RuntimeCapability) => Promise<boolean>
}

/** The `gl` API spoken over runtime RPC to the server that owns the repo. */
export function createRuntimeGitLabApi(transport: RuntimeGitLabTransport): GitLabApi {
  const route = <Result>(method: WebGitLabRuntimeMethod, args?: unknown): Promise<Result> =>
    transport.call<Result>(method, mapRepoPathArg(args))

  const forward =
    <K extends WebGitLabRouteKey>(key: K) =>
    (args?: Parameters<GitLabApi[K]>[0]) =>
      route<GitLabApiResult<K>>(GITLAB_WEB_RPC_METHODS[key], args)

  return {
    viewer: () => Promise.resolve(null),
    diagnoseAuth: () => route<GitLabApiResult<'diagnoseAuth'>>(GITLAB_WEB_RPC_METHODS.diagnoseAuth),
    rateLimit: forward('rateLimit'),
    projectSlug: () => Promise.resolve(null),
    mrForBranch: () => Promise.resolve(null),
    mr: () => Promise.resolve(null),
    listMRs: async (args) => {
      if (!args.involvement) {
        return route<GitLabApiResult<'listMRs'>>(GITLAB_WEB_RPC_METHODS.listMRs, args)
      }
      try {
        return await transport.call<GitLabApiResult<'listMRs'>>(
          GITLAB_WEB_RPC_METHODS.listMRs,
          mapRepoPathArg(args),
          { requiredCapability: GITLAB_MR_INVOLVEMENT_RUNTIME_CAPABILITY }
        )
      } catch (error) {
        if (!(error instanceof RuntimeCapabilityMissingError)) {
          throw error
        }
        return {
          items: [],
          page: args.page ?? 1,
          perPage: args.perPage ?? 20,
          totalCount: 0,
          totalPages: 0,
          error: { type: 'unknown', message: GITLAB_MR_INVOLVEMENT_UPDATE_REQUIRED_MESSAGE }
        }
      }
    },
    listWorkItems: forward('listWorkItems'),
    issue: () => Promise.resolve(null),
    listIssues: forward('listIssues'),
    createIssue: forward('createIssue'),
    updateIssue: forward('updateIssue'),
    addIssueComment: forward('addIssueComment'),
    listLabels: forward('listLabels'),
    // Why empty on method_not_found: a host older than this RPC simply offers no reviewers.
    listAssignableUsers: (args) =>
      route<GitLabApiResult<'listAssignableUsers'>>(
        GITLAB_WEB_RPC_METHODS.listAssignableUsers,
        args
      ).catch((error: unknown) => {
        if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
          return []
        }
        throw error
      }),
    todos: async ({ repoOwnerExecutionHostId: _owner, background: _background, ...args }) => {
      const needsCapability =
        (args.state !== undefined && args.state !== 'pending') || args.action !== undefined
      if (!needsCapability) {
        return route<GitLabApiResult<'todos'>>(GITLAB_WEB_RPC_METHODS.todos, args)
      }
      try {
        return await transport.call<GitLabApiResult<'todos'>>(
          GITLAB_WEB_RPC_METHODS.todos,
          mapRepoPathArg(args),
          { requiredCapability: GITLAB_TODOS_MANAGEMENT_RUNTIME_CAPABILITY }
        )
      } catch (error) {
        if (error instanceof RuntimeCapabilityMissingError) {
          throw new Error(GITLAB_TODOS_MANAGEMENT_UPDATE_REQUIRED_MESSAGE)
        }
        throw error
      }
    },
    markTodoAsDone: async ({ repoOwnerExecutionHostId: _owner, ...args }) => {
      try {
        return await transport.call<GitLabApiResult<'markTodoAsDone'>>(
          GITLAB_WEB_RPC_METHODS.markTodoAsDone,
          mapRepoPathArg(args),
          { requiredCapability: GITLAB_TODOS_MANAGEMENT_RUNTIME_CAPABILITY }
        )
      } catch (error) {
        if (error instanceof RuntimeCapabilityMissingError) {
          return { ok: false, error: GITLAB_TODOS_MANAGEMENT_UPDATE_REQUIRED_MESSAGE }
        }
        throw error
      }
    },
    markAllTodosAsDone: async ({ repoOwnerExecutionHostId: _owner, ...args }) => {
      try {
        return await transport.call<GitLabApiResult<'markAllTodosAsDone'>>(
          GITLAB_WEB_RPC_METHODS.markAllTodosAsDone,
          mapRepoPathArg(args),
          { requiredCapability: GITLAB_TODOS_MANAGEMENT_RUNTIME_CAPABILITY }
        )
      } catch (error) {
        if (error instanceof RuntimeCapabilityMissingError) {
          return { ok: false, error: GITLAB_TODOS_MANAGEMENT_UPDATE_REQUIRED_MESSAGE }
        }
        throw error
      }
    },
    // Why: the owner guard names a host as this client sees it; the server resolves the repo itself.
    // The host gates its reads: a poll (`background`) stays passive, an open or Refresh may wake (E9).
    workItemDetails: ({ repoOwnerExecutionHostId: _owner, background, ...args }) =>
      route<GitLabApiResult<'workItemDetails'>>(GITLAB_WEB_RPC_METHODS.workItemDetails, {
        ...args,
        ...(background ? {} : { wakeWslDistro: true })
      }),
    closeMR: (args) =>
      route<GitLabApiResult<'closeMR'>>(GITLAB_WEB_RPC_METHODS.closeMR, {
        ...args,
        state: 'closed'
      }),
    reopenMR: (args) =>
      route<GitLabApiResult<'reopenMR'>>(GITLAB_WEB_RPC_METHODS.reopenMR, {
        ...args,
        state: 'opened'
      }),
    mergeMR: forward('mergeMR'),
    updateMR: async (args) => {
      if (
        args.updates.readyForReview &&
        !(await transport.supportsCapability(GITLAB_READY_FOR_REVIEW_RUNTIME_CAPABILITY))
      ) {
        return { ok: false, error: GITLAB_READY_FOR_REVIEW_UPDATE_REQUIRED_MESSAGE }
      }
      return route<GitLabApiResult<'updateMR'>>(GITLAB_WEB_RPC_METHODS.updateMR, args)
    },
    updateMRReviewers: forward('updateMRReviewers'),
    addMRComment: forward('addMRComment'),
    addMRInlineComment: forward('addMRInlineComment'),
    resolveMRDiscussion: forward('resolveMRDiscussion'),
    jobTrace: forward('jobTrace'),
    retryJob: forward('retryJob'),
    workItemByPath: forward('workItemByPath')
  } satisfies GitLabApi
}
