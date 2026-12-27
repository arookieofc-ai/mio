import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { isEndResult } from '../../../../../shared/remote-runtime/control/remote-runtime-shared-control-protocol'
import type { RuntimeSyncWindowGraph } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { callRuntimeEnvelope, getRemoteRuntimeStatus } from '../../runtime/client/web-runtime-calls'
import {
  getClientForEnvironment,
  manuallyDisconnectedEnvironmentIds,
  requireActiveEnvironment
} from '../../runtime/client/web-runtime-session'
import { noopUnsubscribe } from '../web-storage'

export function createWebRuntimeApi(): NonNullable<Partial<PreloadApi>['runtime']> {
  return {
    syncAgentStatus: async () => ({ accepted: false, reason: 'superseded' }),
    syncWindowGraph: async (_graph: RuntimeSyncWindowGraph) => getRemoteRuntimeStatus(),
    getStatus: () => getRemoteRuntimeStatus(),
    call: ({ method, params, timeoutMs }) => callRuntimeEnvelope(method, params, timeoutMs),
    subscribe: async ({ method, params }, callback) => {
      const environment = requireActiveEnvironment()
      let ended = false
      let unsubscribed = false
      let latestRuntimeId = environment.runtimeId ?? ''
      const subscription = await getClientForEnvironment(environment).subscribe(method, params, {
        onResponse: (response) => {
          if (unsubscribed) {
            return
          }
          if (response.ok && response._meta.runtimeId) {
            latestRuntimeId = response._meta.runtimeId
          }
          if (!response.ok || isEndResult(response.result)) {
            ended = true
          }
          callback(response)
        },
        // Local callers watch the response stream alone, so surface transport drops as terminal frames.
        onError: (error) => {
          if (ended || unsubscribed) {
            return
          }
          ended = true
          callback({
            id: 'web-runtime-subscription-error',
            ok: false,
            error,
            _meta: { runtimeId: latestRuntimeId || null }
          })
        },
        onClose: () => {
          if (ended || unsubscribed) {
            return
          }
          ended = true
          callback({
            id: 'web-runtime-subscription-end',
            ok: true,
            result: { type: 'end' },
            _meta: { runtimeId: latestRuntimeId }
          })
        }
      })
      if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
        unsubscribed = true
        subscription.unsubscribe()
        throw new Error('runtime_manually_disconnected')
      }
      return {
        ...subscription,
        unsubscribe: () => {
          unsubscribed = true
          subscription.unsubscribe()
        }
      }
    },
    getTerminalFitOverrides: () => Promise.resolve([]),
    getTerminalDrivers: () => Promise.resolve([]),
    getBrowserDrivers: () => Promise.resolve([]),
    // Why: the web client never hosts a guest webview, so it has nothing to keep paintable.
    getBrowserRemoteViewerPages: () => Promise.resolve([]),
    // Why: client-hosted rows describe pages a paired desktop renders for a host; the web client
    // is never that host.
    getClientHostedBrowserRows: () => Promise.resolve([]),
    restoreTerminalFit: () => Promise.resolve({ restored: false }),
    reclaimBrowserForDesktop: () => Promise.resolve({ reclaimed: false }),
    onTerminalFitOverrideChanged: () => noopUnsubscribe,
    onTerminalDriverChanged: () => noopUnsubscribe,
    onNativeChatLaunchDraftResolved: () => noopUnsubscribe,
    onBrowserDriverChanged: () => noopUnsubscribe,
    onBrowserRemoteViewersChanged: () => noopUnsubscribe,
    onClientHostedBrowserRowsChanged: () => noopUnsubscribe,
    // A web client builds its own view and never reads the host's sidebar feed.
    onSidebarInputsChanged: () => noopUnsubscribe,
    // A web client hears its host's worker notices on the runtime client-event stream.
    onOrchestrationSessionWorkersChanged: () => noopUnsubscribe
  }
}
