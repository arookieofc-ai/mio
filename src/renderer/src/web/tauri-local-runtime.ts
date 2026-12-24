import { isTauriNativeHost } from './tauri-native-host'
import {
  getLocalProxyRuntimeEnvironmentId,
  isLocalProxyRuntimeEnvironmentId
} from '../../../shared/execution-host/local-proxy-runtime-environment'

export function getTauriRuntimeEnvironmentId(): string | undefined {
  return getLocalProxyRuntimeEnvironmentId()
}

export function isTauriLocalRuntimeEnvironmentId(
  environmentId: string | null | undefined
): boolean {
  return isTauriNativeHost() && isLocalProxyRuntimeEnvironmentId(environmentId)
}

export function isTauriWorkflowCommandHost(environmentId: string | undefined): boolean {
  return (
    isTauriNativeHost() &&
    (environmentId === undefined || isLocalProxyRuntimeEnvironmentId(environmentId))
  )
}
