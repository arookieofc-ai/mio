import type { PreloadApi } from '../../../shared/desktop-api/api-types'
import type { ComputerAwakeStatus } from '../../../shared/app-lifecycle/computer-awake-mode'
import { isLocalProxyRuntimeEnvironmentId } from '../../../shared/execution-host/local-proxy-runtime-environment'
import { invokeNative, isTauriNativeHost, listenNative } from './tauri-native-host'
import { createWebRuntimeApi } from './preload-api/runtime/web-runtime-api'
import { subscribeWebRuntimeStatus, webRuntimeState } from './runtime/client/web-runtime-session'

const EVENT_AGENT_AWAKE_CHANGED = 'agentAwake:changed'

type NativeAgentAwakeApi = NonNullable<Partial<PreloadApi>['agentAwake']>
type AwakeSubscription = { unsubscribe?: () => void }

let awakeSubscriptionStarted = false

function startAwakeVerdictBridge(): void {
  if (awakeSubscriptionStarted) {
    return
  }
  awakeSubscriptionStarted = true
  let current: AwakeSubscription | undefined
  const connect = async (): Promise<void> => {
    // Before Tauri pairs, subscribe would fall back to the last launch's stored endpoint.
    const localId = webRuntimeState.activeEnvironment?.id
    if (current || !isLocalProxyRuntimeEnvironmentId(localId)) {
      return
    }
    const attempt: AwakeSubscription = {}
    current = attempt
    try {
      const subscription = await createWebRuntimeApi().subscribe(
        { method: 'agentAwake.subscribeStatus', params: null },
        (response) => {
          if (
            current !== attempt ||
            !response.ok ||
            webRuntimeState.activeEnvironment?.id !== localId
          ) {
            return
          }
          const status = response.result
          if (
            !status ||
            typeof status !== 'object' ||
            !('mode' in status) ||
            !('active' in status) ||
            (status.mode !== 'on' && status.mode !== 'off' && status.mode !== 'auto') ||
            typeof status.active !== 'boolean'
          ) {
            return
          }
          void invokeNative('mio_agent_awake_set_active', {
            mode: status.mode,
            active: status.active
          }).catch(() => {})
        }
      )
      if (current === attempt) {
        attempt.unsubscribe = () => subscription.unsubscribe()
      } else {
        subscription.unsubscribe()
      }
    } catch {
      if (current === attempt) {
        current = undefined
      }
    }
  }
  subscribeWebRuntimeStatus((snapshot) => {
    if (!isLocalProxyRuntimeEnvironmentId(snapshot.environmentId)) {
      return
    }
    if (snapshot.retired) {
      const previous = current
      current = undefined
      previous?.unsubscribe?.()
    } else if (snapshot.transport === 'ready' && snapshot.verification === 'verified') {
      void connect()
    }
  })
  void connect()
}

export function createTauriNativeAgentAwakeApi(): NativeAgentAwakeApi | undefined {
  if (!isTauriNativeHost()) {
    return undefined
  }
  startAwakeVerdictBridge()
  return {
    getStatus: () => invokeNative<ComputerAwakeStatus>('mio_agent_awake_status'),
    onChanged: (callback) => listenNative<ComputerAwakeStatus>(EVENT_AGENT_AWAKE_CHANGED, callback)
  }
}
