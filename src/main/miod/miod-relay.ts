import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  relayStatusCellUrl,
  type MobileRelayStatusDetail
} from '../../shared/remote-runtime/relay/mobile-relay-status'
import { installRelayHost, type RelayHost } from '../runtime/mobile-cloud-relay/relay-host-install'
import type { MioRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { BackendServiceCleanup } from '../backend/service-composition'

export type MiodRelay = Pick<RelayHost, 'accountChanged' | 'signOutStarted'> & {
  start: (rpc: MioRuntimeRpcServer) => void
  status: () => MobileRelayStatusDetail
  onStatus: (listener: (detail: MobileRelayStatusDetail) => void) => () => void
}

/**
 * miod's relay, as its own Mio account and keys, so phones reach it without a direct path.
 * Created before the account so its sign-in and sign-out hooks always find it.
 */
export function createMiodRelay(
  registerCleanup: (cleanup: BackendServiceCleanup) => void,
  install: typeof installRelayHost = installRelayHost
): MiodRelay {
  let host: RelayHost | null = null
  let stopping = false
  let last: MobileRelayStatusDetail = { status: 'offline' }
  const listeners = new Set<(detail: MobileRelayStatusDetail) => void>()
  return {
    status: () => last,
    onStatus: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    accountChanged: () => host?.accountChanged(),
    signOutStarted: () => host?.signOutStarted(),
    // Call after RPC starts and automations register their cleanups: cleanups run newest first, so
    // the fence comes before both.
    start: (rpc) => {
      const app = getAppEnvironment()
      const started = install({
        runtimeRpc: rpc,
        userDataPath: app.getPath('userData'),
        appVersion: app.getVersion(),
        // miod applies no persisted proxy.
        whenNetworkReady: Promise.resolve(),
        isFenced: () => stopping,
        onStatus: (status, cellUrl, clockOffsetMs) => {
          if (status !== last.status) {
            console.error(`[miod] relay ${status}`)
          }
          last = { status, cellUrl: relayStatusCellUrl(status, cellUrl), clockOffsetMs }
          for (const listener of listeners) {
            listener(last)
          }
        }
      })
      host = started
      registerCleanup(() => {
        stopping = true
        started.fence()
        started.stop()
      })
    }
  }
}
