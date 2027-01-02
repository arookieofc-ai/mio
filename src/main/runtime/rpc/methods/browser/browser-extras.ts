import { workspaceCall, workspaceMethod } from '../method-by-permission'
import { assertRpcClipboardTextWriteWithinLimit } from '../../clipboard/rpc-clipboard-text-validation'
import {
  BrowserTarget,
  ExpectUrlBrowserTarget
} from '../../../../../shared/rpc-contract/rpc-param-primitives'
import {
  ClipboardWrite,
  CookieDelete,
  CookieGet,
  CookieSet,
  DialogAccept,
  Geolocation,
  InterceptEnable,
  MouseButton,
  MouseWheel,
  MouseXY,
  SetCredentials,
  SetDevice,
  SetHeaders,
  SetMedia,
  SetOffline,
  StorageKey,
  StorageKeyValue,
  Viewport
} from '../../../../../shared/rpc-contract/browser/browser-params'
import { MouseClick } from '../../../../../shared/rpc-contract/browser/browser-extras-params'

export const BROWSER_EXTRA_METHODS = [
  workspaceCall('browser.cookie.get', CookieGet, 'browserCookieGet'),
  workspaceCall('browser.cookie.set', CookieSet, 'browserCookieSet'),
  workspaceCall('browser.cookie.delete', CookieDelete, 'browserCookieDelete'),
  workspaceCall('browser.viewport', Viewport, 'browserSetViewport'),
  workspaceCall('browser.geolocation', Geolocation, 'browserSetGeolocation'),
  workspaceCall('browser.intercept.enable', InterceptEnable, 'browserInterceptEnable'),
  workspaceCall('browser.intercept.disable', BrowserTarget, 'browserInterceptDisable'),
  workspaceCall('browser.intercept.list', BrowserTarget, 'browserInterceptList'),
  workspaceCall('browser.mouseMove', MouseXY, 'browserMouseMove'),
  workspaceCall('browser.mouseDown', MouseButton, 'browserMouseDown'),
  workspaceCall('browser.mouseClick', MouseClick, 'browserMouseClick'),
  workspaceCall('browser.mouseUp', MouseButton, 'browserMouseUp'),
  workspaceCall('browser.mouseWheel', MouseWheel, 'browserMouseWheel'),
  workspaceCall('browser.setDevice', SetDevice, 'browserSetDevice'),
  workspaceCall('browser.setOffline', SetOffline, 'browserSetOffline'),
  workspaceCall('browser.setHeaders', SetHeaders, 'browserSetHeaders'),
  workspaceCall('browser.setCredentials', SetCredentials, 'browserSetCredentials'),
  workspaceCall('browser.setMedia', SetMedia, 'browserSetMedia'),
  workspaceCall('browser.clipboardRead', BrowserTarget, 'browserClipboardRead'),
  workspaceMethod('browser.clipboardWrite', ClipboardWrite, async (params, { runtime }) => {
    await assertRpcClipboardTextWriteWithinLimit(params.text)
    return runtime.browserClipboardWrite(params)
  }),
  workspaceCall('browser.dialogAccept', DialogAccept, 'browserDialogAccept'),
  workspaceCall('browser.dialogDismiss', ExpectUrlBrowserTarget, 'browserDialogDismiss'),
  workspaceCall('browser.storage.local.get', StorageKey, 'browserStorageLocalGet'),
  workspaceCall('browser.storage.local.set', StorageKeyValue, 'browserStorageLocalSet'),
  workspaceCall('browser.storage.local.clear', ExpectUrlBrowserTarget, 'browserStorageLocalClear'),
  workspaceCall('browser.storage.session.get', StorageKey, 'browserStorageSessionGet'),
  workspaceCall('browser.storage.session.set', StorageKeyValue, 'browserStorageSessionSet'),
  workspaceCall(
    'browser.storage.session.clear',
    ExpectUrlBrowserTarget,
    'browserStorageSessionClear'
  )
]
