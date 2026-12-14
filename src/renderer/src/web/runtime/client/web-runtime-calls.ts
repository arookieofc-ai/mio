import {
  RuntimeConnectionChangedBeforeSendError,
  unwrapRuntimeRpcResult
} from '../../../runtime/rpc/calls/runtime-rpc-result'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type { WebRuntimeSubscribeOptions } from './web-runtime-subscription-contract'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { runtimeExecutionOwner } from '../../../../../shared/execution-host/local-proxy-runtime-environment'
import { adoptEndpointRepo } from '../../../../../shared/project/catalog/endpoint-catalog-adoption'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeStatus } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { Worktree } from '../../../../../shared/worktree/types'
import {
  getClientForEnvironment,
  observeWebRuntimeStatus,
  manuallyDisconnectedEnvironmentIds,
  manuallyDisconnectedResponse,
  requireActiveEnvironment,
  resolveEnvironment,
  runtimeCallQueuePool,
  updateEnvironmentFromResponse
} from './web-runtime-session'
import { RUNTIME_CONNECTION_CHANGED_MESSAGE } from './web-runtime-request-registry'

export type WebRuntimeResultCaller = <TResult>(
  method: string,
  params?: unknown,
  timeoutMs?: number,
  responseTimeoutMs?: number
) => Promise<TResult>

export type WebRuntimeEnvelopeCaller = <TResult>(
  method: string,
  params?: unknown,
  timeoutMs?: number,
  responseTimeoutMs?: number
) => Promise<RuntimeRpcResponse<TResult>>

export async function callRuntimeEnvelope<TResult = unknown>(
  method: string,
  params?: unknown,
  timeoutMs?: number,
  responseTimeoutMs?: number
): Promise<RuntimeRpcResponse<TResult>> {
  const environment = requireActiveEnvironment()
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return manuallyDisconnectedResponse(environment)
  }
  const response = await runtimeCallQueuePool.enqueue(
    environment.id,
    method,
    () => {
      if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
        return Promise.resolve(manuallyDisconnectedResponse(environment))
      }
      return getClientForEnvironment(environment).call(method, params, {
        timeoutMs,
        ...(responseTimeoutMs !== undefined ? { responseTimeoutMs } : {})
      })
    },
    0,
    undefined,
    params
  )
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return manuallyDisconnectedResponse(environment)
  }
  updateEnvironmentFromResponse(environment, response)
  return response as RuntimeRpcResponse<TResult>
}

export function assertEnvironmentPairing(selector: string, expectedRevision?: number): void {
  const current = resolveEnvironment(selector)
  if (
    expectedRevision !== undefined &&
    (current.pairingRevision ?? current.createdAt) !== expectedRevision
  ) {
    throw new RuntimeConnectionChangedBeforeSendError(
      'The paired Mio server changed while the request was in progress.'
    )
  }
}

/** Per client (epochs restart with each client): the connection whose runtime last answered a status probe. */
const probedConnections = new WeakMap<object, { epoch: number; runtimeId: string }>()

function responseRuntimeId(response: unknown): string | undefined {
  if (typeof response !== 'object' || response === null || !('_meta' in response)) {
    return undefined
  }
  const meta: unknown = response._meta
  return typeof meta === 'object' && meta !== null && 'runtimeId' in meta
    ? typeof meta.runtimeId === 'string'
      ? meta.runtimeId
      : undefined
    : undefined
}

type RuntimeClient = ReturnType<typeof getClientForEnvironment>

async function probeRuntimeStatus(
  client: RuntimeClient,
  params: unknown,
  timeoutMs: number | undefined
): Promise<RuntimeRpcResponse<unknown>> {
  const epoch = client.connectionEpoch
  const response = await client.call('status.get', params, { timeoutMs })
  const runtimeId = responseRuntimeId(response)
  if (response.ok && runtimeId && client.connectionEpoch === epoch) {
    probedConnections.set(client, { epoch, runtimeId })
  }
  return response
}

/** Pin capability-shaped requests to the probed connection; clients reconnect internally, and probes outside this wrapper provide no proof, so re-probe stale/missing evidence. */
async function callPinnedToRuntime(
  client: RuntimeClient,
  method: string,
  params: unknown,
  timeoutMs: number | undefined,
  expectedEnvironmentRuntimeId: string | undefined,
  responseTimeoutMs?: number
): Promise<RuntimeRpcResponse<unknown>> {
  if (method === 'status.get') {
    return probeRuntimeStatus(client, params, timeoutMs)
  }
  if (expectedEnvironmentRuntimeId === undefined) {
    return client.call(method, params, {
      timeoutMs,
      ...(responseTimeoutMs !== undefined ? { responseTimeoutMs } : {})
    })
  }
  if (probedConnections.get(client)?.epoch !== client.connectionEpoch) {
    await probeRuntimeStatus(client, undefined, timeoutMs)
  }
  const probed = probedConnections.get(client)
  if (probed?.runtimeId !== expectedEnvironmentRuntimeId) {
    throw new RuntimeConnectionChangedBeforeSendError(RUNTIME_CONNECTION_CHANGED_MESSAGE)
  }
  return client.call(method, params, {
    timeoutMs,
    ...(responseTimeoutMs !== undefined ? { responseTimeoutMs } : {}),
    expectedConnectionEpoch: probed.epoch
  })
}

export async function callEnvironmentEnvelope<TResult = unknown>(
  selector: string,
  method: string,
  params?: unknown,
  timeoutMs?: number,
  expectedEnvironmentPairingRevision?: number,
  expectedEnvironmentRuntimeId?: string,
  responseTimeoutMs?: number
): Promise<RuntimeRpcResponse<TResult>> {
  const environment = resolveEnvironment(selector)
  const assertPairing = () => assertEnvironmentPairing(selector, expectedEnvironmentPairingRevision)
  assertPairing()
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return manuallyDisconnectedResponse(environment)
  }
  const response = await runtimeCallQueuePool.enqueue(
    environment.id,
    method,
    () => {
      assertPairing()
      if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
        return Promise.resolve(manuallyDisconnectedResponse(environment))
      }
      return callPinnedToRuntime(
        getClientForEnvironment(environment),
        method,
        params,
        timeoutMs,
        expectedEnvironmentRuntimeId,
        responseTimeoutMs
      )
    },
    0,
    undefined,
    params
  )
  if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
    return manuallyDisconnectedResponse(environment)
  }
  updateEnvironmentFromResponse(environment, response)
  return response as RuntimeRpcResponse<TResult>
}

export async function callRuntimeResult<TResult>(
  method: string,
  params?: unknown,
  timeoutMs?: number,
  responseTimeoutMs?: number
): Promise<TResult> {
  return unwrapRuntimeRpcResult(
    await callRuntimeEnvelope<TResult>(method, params, timeoutMs, responseTimeoutMs)
  )
}

export async function callRuntimeResultWithOwner<TResult>(
  method: string,
  params?: unknown,
  timeoutMs?: number
): Promise<{ result: TResult; hostId: ExecutionHostId; environmentId: string }> {
  const environmentId = requireActiveEnvironment().id
  const hostId = runtimeExecutionOwner(environmentId)
  const result = await callRuntimeResult<TResult>(method, params, timeoutMs)
  return { result, hostId, environmentId }
}

export function withRuntimeRepoOwner(repo: Repo, hostId: ExecutionHostId): Repo {
  return hostId === LOCAL_EXECUTION_HOST_ID
    ? adoptEndpointRepo({ kind: 'local' }, repo)
    : { ...repo, executionHostId: hostId }
}

export function withRuntimeRepoMutationOwner(
  result: { repo: Repo } | { error: string },
  hostId: ExecutionHostId
): { repo: Repo } | { error: string } {
  return 'repo' in result ? { ...result, repo: withRuntimeRepoOwner(result.repo, hostId) } : result
}

export function withRuntimeWorktreeOwner<T extends Worktree>(
  worktree: T,
  hostId: ExecutionHostId
): T {
  const runtimeOwner = parseExecutionHostId(hostId)
  if (runtimeOwner?.kind !== 'runtime') {
    return worktree
  }
  return { ...worktree, runtimeOwnerEnvironmentId: runtimeOwner.environmentId }
}

export async function getRemoteRuntimeStatus(): Promise<RuntimeStatus> {
  return callRuntimeResult<RuntimeStatus>('status.get', undefined, 15_000)
}

export function pinnedWebSubscriptionOptions(
  selector: string,
  expectedRevision?: number,
  expectedRuntimeId?: string
): Pick<WebRuntimeSubscribeOptions, 'expectedEnvironmentRuntimeId' | 'beforeSend'> {
  return expectedRuntimeId === undefined
    ? {}
    : {
        expectedEnvironmentRuntimeId: expectedRuntimeId,
        beforeSend: () => {
          assertEnvironmentPairing(selector, expectedRevision)
          if (manuallyDisconnectedEnvironmentIds.has(resolveEnvironment(selector).id)) {
            throw new Error('runtime_manually_disconnected')
          }
        }
      }
}

export const callWebRuntimeEnvironment: PreloadApi['runtimeEnvironments']['call'] = ({
  selector,
  method,
  params,
  timeoutMs,
  responseTimeoutMs,
  expectedEnvironmentPairingRevision,
  expectedEnvironmentRuntimeId
}) =>
  callEnvironmentEnvelope(
    selector,
    method,
    params,
    timeoutMs,
    expectedEnvironmentPairingRevision,
    expectedEnvironmentRuntimeId,
    responseTimeoutMs
  )

export const getWebRuntimeStatus: PreloadApi['runtimeEnvironments']['getStatus'] = ({
  selector,
  timeoutMs,
  observeOnly
}) =>
  observeOnly
    ? observeWebRuntimeStatus(selector, timeoutMs)
    : callEnvironmentEnvelope<RuntimeStatus>(selector, 'status.get', undefined, timeoutMs)
