import process from 'node:process'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { DesktopPushService } from '../../runtime/push/desktop-push-service'
import { resolvePushGatewayOrigin } from '../../runtime/push/push-gateway-origin'
import type { MioRuntimeService } from '../../runtime/mio-runtime'
import type { MioRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { isGuiIsolationMode } from './miod-gui-isolation'

/** Phones register push tokens with this host; the service stops when miod quits. */
export function startMiodDesktopPushService(
  runtime: MioRuntimeService,
  runtimeRpc: MioRuntimeRpcServer
): void {
  if (isGuiIsolationMode()) {
    return
  }
  const pushService = DesktopPushService.create({
    runtime,
    runtimeRpc,
    gatewayUrl: resolvePushGatewayOrigin(process.env, getAppEnvironment().isPackaged())
  })
  pushService?.start()
  getAppEnvironment().onWillQuit(() => pushService?.stop())
}
