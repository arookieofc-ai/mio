import type { ComputerActionCapabilityMethod } from '../../shared/computer/computer-action-capability'
import type {
  ComputerActionResult,
  ComputerLaunchAppResult,
  ComputerListAppsResult,
  ComputerListWindowsResult,
  ComputerSnapshotResult
} from '../../shared/computer/computer-use-runtime-types'
import { RuntimeClientError } from './runtime-client-error'

export type ComputerProviderResults = Record<
  ComputerActionCapabilityMethod,
  ComputerActionResult
> & {
  listApps: ComputerListAppsResult
  launchApp: ComputerLaunchAppResult
  listWindows: ComputerListWindowsResult
  getAppState: ComputerSnapshotResult
}

export type ComputerProviderResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { code: string; message: string } }

export type PendingComputerRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export function settleComputerRequest(
  requests: Map<number, PendingComputerRequest>,
  response: ComputerProviderResponse
): void {
  const pending = requests.get(response.id)
  if (!pending) {
    return
  }
  clearTimeout(pending.timer)
  requests.delete(response.id)
  if (response.ok) {
    pending.resolve(response.result)
    return
  }
  pending.reject(new RuntimeClientError(response.error.code, response.error.message))
}

export function rejectComputerRequests(
  requests: Map<number, PendingComputerRequest>,
  error: Error | (() => Error)
): void {
  for (const [id, pending] of requests) {
    clearTimeout(pending.timer)
    pending.reject(typeof error === 'function' ? error() : error)
    requests.delete(id)
  }
}
