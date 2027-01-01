import type { LinearApi } from '../../../../shared/desktop-api/api/work-items/linear-api'
import type { RpcMethodName } from '../../../../shared/rpc-contract/rpc-params-catalog.generated'
import type { LinearIssue } from '../../../../shared/linear/issue-types'
import type {
  LinearCollectionResult,
  LinearConnectionStatus,
  LinearViewer,
  LinearWorkspace,
  LinearWorkspaceSelection
} from '../../../../shared/linear/workspace-types'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '../rpc/compatibility/runtime-capability-proof'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  rowLessSourceTarget,
  type RowLessSource as RuntimeLinearSettings
} from '@/runtime/hosts/selection/default-creation-host'
import { isRuntimeProviderSearchQueryWithinLimit } from '../issue-search/runtime-provider-search-bounds'
import type { LinearIssueAttributeFilter } from '../../../../shared/linear/issue-attribute-filter'
import {
  canonicalizeLinearIssueAttributeFilter,
  isEmptyLinearIssueAttributeFilter
} from '../../../../shared/linear/issue-attribute-filter'
import { LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY } from '../../../../shared/work-items/task-source-runtime-capabilities'

// Stores swallow ordinary read failures; rethrow typed mixed-version refusal so UI offers upgrade instead of falsely empty filtered results.
export class LinearIssueAttributeFilterUnsupportedError extends Error {
  constructor(message = 'This remote runtime must be updated to filter Linear issues.') {
    super(message)
    this.name = 'LinearIssueAttributeFilterUnsupportedError'
  }
}

export function isLinearIssueAttributeFilterUnsupportedError(
  error: unknown
): error is LinearIssueAttributeFilterUnsupportedError {
  return error instanceof LinearIssueAttributeFilterUnsupportedError
}

export type LinearIssueFilter = 'assigned' | 'created' | 'all' | 'completed'
export type LinearConnectResult =
  | { ok: true; viewer: LinearViewer; workspace?: LinearWorkspace }
  | { ok: false; error: string }
export type LinearCreateIssueResult = Awaited<ReturnType<LinearApi['createIssue']>>
export type LinearCreateProjectResult = Awaited<ReturnType<LinearApi['createProject']>>
export type LinearMutationResult = Awaited<ReturnType<LinearApi['updateIssue']>>
export type LinearCommentResult = Awaited<ReturnType<LinearApi['addIssueComment']>>
export type LinearReadOptions = { force?: boolean }
type LinearConnectionOptions = {
  admissionSignal?: AbortSignal
  expectedEnvironmentPairingRevision?: number
}

export function linearReadForce(options?: LinearReadOptions): { force: true } | {} {
  return options?.force ? { force: true } : {}
}

export function getLinearRuntimeTarget(source: RuntimeLinearSettings): RuntimeClientTarget {
  return rowLessSourceTarget(source)
}

// Only one-argument methods with the same payload and reply on both transports.
export type LinearRequestMethod = Exclude<
  keyof LinearApi,
  | 'onLinkedIssueUpdated'
  | 'connect'
  | 'disconnect'
  | 'status'
  | 'testConnection'
  | 'selectWorkspace'
  | 'listIssues'
>
type LinearResult<M extends LinearRequestMethod> = Awaited<ReturnType<LinearApi[M]>>
type LinearRequests = {
  [M in LinearRequestMethod]: (params: Parameters<LinearApi[M]>[0]) => Promise<LinearResult<M>>
}

export function requestLinear<M extends LinearRequestMethod>(
  target: RuntimeClientTarget,
  method: M,
  params: Parameters<LinearApi[M]>[0],
  localOverride?: LinearRequests[M]
): Promise<LinearResult<M>> {
  if (target.kind === 'environment') {
    return callRuntimeRpc<LinearResult<M>>(
      target,
      `linear.${method}` satisfies RpcMethodName,
      params,
      { timeoutMs: 30_000 }
    )
  }
  if (localOverride) {
    return localOverride(params)
  }
  const linear: LinearRequests = window.api.linear
  return linear[method](params)
}

function normalizeLinearIssueCollectionResult(
  result: unknown
): LinearCollectionResult<LinearIssue> {
  if (Array.isArray(result)) {
    return { items: result as LinearIssue[] }
  }
  if (!result || typeof result !== 'object') {
    return { items: [] }
  }
  const collection = result as Partial<LinearCollectionResult<LinearIssue>>
  if (!Array.isArray(collection.items)) {
    return { items: [] }
  }
  return {
    items: collection.items,
    ...(Array.isArray(collection.errors) ? { errors: collection.errors } : {}),
    ...(typeof collection.hasMore === 'boolean' ? { hasMore: collection.hasMore } : {})
  }
}

export async function linearStatus(
  settings: RuntimeLinearSettings
): Promise<LinearConnectionStatus> {
  return linearStatusForTarget(getLinearRuntimeTarget(settings))
}

export async function linearStatusForTarget(
  target: RuntimeClientTarget,
  options?: LinearConnectionOptions
): Promise<LinearConnectionStatus> {
  return target.kind === 'environment'
    ? callRuntimeRpc<LinearConnectionStatus>(target, 'linear.status', undefined, {
        timeoutMs: 15_000,
        ...options
      })
    : window.api.linear.status()
}

export async function linearTestConnectionForTarget(
  target: RuntimeClientTarget,
  workspaceId?: string | null,
  options?: LinearConnectionOptions
): Promise<LinearConnectResult> {
  return target.kind === 'environment'
    ? callRuntimeRpc<LinearConnectResult>(
        target,
        'linear.testConnection',
        workspaceId ? { workspaceId } : undefined,
        {
          timeoutMs: 30_000,
          ...options
        }
      )
    : window.api.linear.testConnection(workspaceId ? { workspaceId } : undefined)
}

export async function linearConnectForTarget(
  target: RuntimeClientTarget,
  apiKey: string,
  options?: LinearConnectionOptions
): Promise<LinearConnectResult> {
  return target.kind === 'environment'
    ? callRuntimeRpc<LinearConnectResult>(
        target,
        'linear.connect',
        { apiKey },
        { timeoutMs: 30_000, ...options }
      )
    : window.api.linear.connect({ apiKey })
}

export async function linearDisconnectWorkspaceForTarget(
  target: RuntimeClientTarget,
  workspaceId?: string | null,
  options?: LinearConnectionOptions
): Promise<void> {
  if (target.kind === 'environment') {
    await callRuntimeRpc<{ ok: true }>(
      target,
      'linear.disconnect',
      workspaceId ? { workspaceId } : undefined,
      {
        timeoutMs: 15_000,
        ...options
      }
    )
    return
  }
  await window.api.linear.disconnect(workspaceId ? { workspaceId } : undefined)
}

export async function linearSelectWorkspace(
  settings: RuntimeLinearSettings,
  workspaceId: LinearWorkspaceSelection
): Promise<LinearConnectionStatus> {
  const target = getLinearRuntimeTarget(settings)
  return target.kind === 'environment'
    ? callRuntimeRpc<LinearConnectionStatus>(
        target,
        'linear.selectWorkspace',
        { workspaceId },
        { timeoutMs: 15_000 }
      )
    : window.api.linear.selectWorkspace({ workspaceId })
}

export async function linearSearchIssues(
  settings: RuntimeLinearSettings,
  query: string,
  limit?: number,
  workspaceId?: LinearWorkspaceSelection | null
): Promise<LinearIssue[]> {
  return linearSearchIssuesForTarget(getLinearRuntimeTarget(settings), query, limit, workspaceId)
}

export async function linearSearchIssuesForTarget(
  target: RuntimeClientTarget,
  query: string,
  limit?: number,
  workspaceId?: LinearWorkspaceSelection | null
): Promise<LinearIssue[]> {
  if (!isRuntimeProviderSearchQueryWithinLimit(query)) {
    return []
  }
  return requestLinear(target, 'searchIssues', {
    query,
    limit,
    workspaceId: workspaceId ?? undefined
  })
}

export async function linearListIssues(
  settings: RuntimeLinearSettings,
  filter?: LinearIssueFilter,
  limit?: number,
  workspaceId?: LinearWorkspaceSelection | null,
  attributeFilter?: LinearIssueAttributeFilter | null
): Promise<LinearCollectionResult<LinearIssue>> {
  const target = getLinearRuntimeTarget(settings)
  const canonicalAttributeFilter =
    attributeFilter && !isEmptyLinearIssueAttributeFilter(attributeFilter)
      ? canonicalizeLinearIssueAttributeFilter(attributeFilter)
      : undefined
  const payload = {
    filter,
    limit,
    workspaceId: workspaceId ?? undefined,
    ...(canonicalAttributeFilter ? { attributeFilter: canonicalAttributeFilter } : {})
  }
  if (
    target.kind === 'environment' &&
    canonicalAttributeFilter &&
    !(await runtimeEnvironmentSupportsCapability(
      target.environmentId,
      LINEAR_ISSUE_ATTRIBUTE_FILTER_RUNTIME_CAPABILITY,
      30_000
    ))
  ) {
    // Old hosts strip unknown params; refuse here or unfiltered rows would display/cache as filtered.
    throw new LinearIssueAttributeFilterUnsupportedError()
  }
  const result =
    target.kind === 'environment'
      ? await callRuntimeRpc<unknown>(target, 'linear.listIssues', payload, {
          timeoutMs: 30_000
        })
      : await window.api.linear.listIssues(payload)
  return normalizeLinearIssueCollectionResult(result)
}
