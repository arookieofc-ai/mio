import { isTauriNativeHost } from '@/web/tauri-native-host'
import { isLocalProxyRuntimeEnvironmentId } from '../../../../../shared/execution-host/local-proxy-runtime-environment'

export function isTauriLocalRuntimeEnvironmentId(
  environmentId: string | null | undefined
): boolean {
  return isTauriNativeHost() && isLocalProxyRuntimeEnvironmentId(environmentId)
}
