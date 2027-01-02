import type {
  BrowserBackResult,
  BrowserCaptureStartResult,
  BrowserCaptureStopResult,
  BrowserCheckResult,
  BrowserClearResult,
  BrowserClickResult,
  BrowserConsoleResult,
  BrowserCookieDeleteResult,
  BrowserCookieGetResult,
  BrowserCookieSetResult,
  BrowserDragResult,
  BrowserEvalResult,
  BrowserFillResult,
  BrowserFocusResult,
  BrowserGeolocationResult,
  BrowserGotoResult,
  BrowserHoverResult,
  BrowserInterceptDisableResult,
  BrowserInterceptEnableResult,
  BrowserKeypressResult,
  BrowserNetworkLogResult,
  BrowserPdfResult,
  BrowserReloadResult,
  BrowserScreencastResult,
  BrowserScreenshotResult,
  BrowserScrollResult,
  BrowserSelectAllResult,
  BrowserSelectResult,
  BrowserSnapshotResult,
  BrowserTypeResult,
  BrowserUploadResult,
  BrowserViewportResult,
  BrowserWaitResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type {
  BrowserScreenshotOptions,
  BrowserSnapshotOptions
} from '../../../../shared/rpc-contract/browser/browser-observation-params'
import type { RpcBinarySender } from '../../rpc/transports/rpc-binary-sender'
import type {
  BrowserScreencastParams,
  BrowserScreencastStartResult
} from '../screencast/browser-screencast-contracts'
import type {
  BrowserAnswerAdmission,
  BrowserCommandTargetParams,
  BrowserDialogAnswer,
  BrowserWaitOptions
} from './browser-command-contracts'
import type { BrowserTabCommands } from '../tabs/browser-tab-commands'

type PageTarget<Options> = Options & BrowserCommandTargetParams
type ElementTarget = PageTarget<{ element: string }>
type ElementValue = ElementTarget & { value: string }
type StorageEntry = PageTarget<{ key: string; value: string }>

type BrowserPageCommands = {
  browserSnapshot(params: PageTarget<BrowserSnapshotOptions>): Promise<BrowserSnapshotResult>
  browserClick(params: ElementTarget): Promise<BrowserClickResult>
  browserGoto(params: PageTarget<{ url: string }>): Promise<BrowserGotoResult>
  browserBack(params: BrowserCommandTargetParams): Promise<BrowserBackResult>
  browserForward(params: BrowserCommandTargetParams): Promise<unknown>
  browserReload(params: BrowserCommandTargetParams): Promise<BrowserReloadResult>

  browserFill(params: ElementValue): Promise<BrowserFillResult>
  browserType(params: PageTarget<{ input: string }>): Promise<BrowserTypeResult>
  browserSelect(params: ElementValue): Promise<BrowserSelectResult>
  browserScroll(
    params: PageTarget<{ direction: 'up' | 'down'; amount?: number }>
  ): Promise<BrowserScrollResult>
  browserHover(params: ElementTarget): Promise<BrowserHoverResult>
  browserDrag(
    params: PageTarget<{
      from: string
      to: string
    }>
  ): Promise<BrowserDragResult>
  browserUpload(
    params: PageTarget<{ element: string; files: string[] }>
  ): Promise<BrowserUploadResult>
  browserWait(params: PageTarget<BrowserWaitOptions>): Promise<BrowserWaitResult>
  browserCheck(
    params: PageTarget<{ element: string; checked: boolean }>
  ): Promise<BrowserCheckResult>
  browserFocus(params: ElementTarget): Promise<BrowserFocusResult>
  browserClear(params: ElementTarget): Promise<BrowserClearResult>
  browserSelectAll(params: ElementTarget): Promise<BrowserSelectAllResult>
  browserKeypress(params: PageTarget<{ key: string }>): Promise<BrowserKeypressResult>
  browserDblclick(params: ElementTarget): Promise<unknown>
  browserScrollIntoView(params: ElementTarget): Promise<unknown>
  browserGet(
    params: PageTarget<{
      what: string
      selector?: string
    }>
  ): Promise<unknown>
  browserIs(params: PageTarget<{ what: string; selector: string }>): Promise<unknown>
  browserFind(
    params: PageTarget<{
      locator: string
      value: string
      action: string
      text?: string
    }>
  ): Promise<unknown>
  browserHighlight(params: PageTarget<{ selector: string }>): Promise<unknown>
  browserExec(params: PageTarget<{ command: string }>): Promise<unknown>

  browserKeyboardInsertText(params: PageTarget<{ text: string }>): Promise<unknown>
  browserMouseMove(params: PageTarget<{ x: number; y: number }>): Promise<unknown>
  browserMouseDown(params: PageTarget<{ button?: string }>): Promise<unknown>
  browserMouseClick(
    params: PageTarget<{
      x: number
      y: number
      button?: string
      radius?: number
      modifiers?: ('cmd' | 'ctrl' | 'alt' | 'shift')[]
    }>
  ): Promise<unknown>
  browserMouseUp(params: PageTarget<{ button?: string }>): Promise<unknown>
  browserMouseWheel(
    params: PageTarget<{
      dy: number
      dx?: number
    }>
  ): Promise<unknown>

  browserScreenshot(params: PageTarget<BrowserScreenshotOptions>): Promise<BrowserScreenshotResult>
  browserPdf(params: BrowserCommandTargetParams): Promise<BrowserPdfResult>
  browserFullScreenshot(
    params: PageTarget<{
      format?: 'png' | 'jpeg'
    }>
  ): Promise<BrowserScreenshotResult>
  browserCaptureStart(params: BrowserCommandTargetParams): Promise<BrowserCaptureStartResult>
  browserCaptureStop(params: BrowserCommandTargetParams): Promise<BrowserCaptureStopResult>
  browserScreencast(
    params: BrowserScreencastParams,
    stream: {
      sendBinary: RpcBinarySender
      emit?: (event: BrowserScreencastResult) => void
      pairedDeviceId?: string
    }
  ): Promise<BrowserScreencastStartResult>
  browserConsoleLog(params: PageTarget<{ limit?: number }>): Promise<BrowserConsoleResult>
  browserEval(
    params: PageTarget<{ expression: string }>,
    signal?: AbortSignal
  ): Promise<BrowserEvalResult>
  browserDialogAccept(
    params: PageTarget<{ text?: string }>,
    admit?: BrowserAnswerAdmission
  ): Promise<BrowserDialogAnswer>
  browserDialogDismiss(
    params: BrowserCommandTargetParams,
    admit?: BrowserAnswerAdmission
  ): Promise<BrowserDialogAnswer>

  browserNetworkLog(params: PageTarget<{ limit?: number }>): Promise<BrowserNetworkLogResult>
  browserCookieGet(params: PageTarget<{ url?: string }>): Promise<BrowserCookieGetResult>
  browserCookieSet(
    params: PageTarget<{
      name: string
      value: string
      domain?: string
      path?: string
      secure?: boolean
      httpOnly?: boolean
      sameSite?: string
      expires?: number
    }>
  ): Promise<BrowserCookieSetResult>
  browserCookieDelete(
    params: PageTarget<{
      name: string
      domain?: string
      url?: string
    }>
  ): Promise<BrowserCookieDeleteResult>
  browserSetViewport(
    params: PageTarget<{
      width: number
      height: number
      deviceScaleFactor?: number
      mobile?: boolean
    }>
  ): Promise<BrowserViewportResult>
  browserSetGeolocation(
    params: PageTarget<{
      latitude: number
      longitude: number
      accuracy?: number
    }>
  ): Promise<BrowserGeolocationResult>
  browserInterceptEnable(
    params: PageTarget<{
      patterns?: string[]
    }>
  ): Promise<BrowserInterceptEnableResult>
  browserInterceptDisable(
    params: BrowserCommandTargetParams
  ): Promise<BrowserInterceptDisableResult>
  browserInterceptList(params: BrowserCommandTargetParams): Promise<{ requests: unknown[] }>
  browserSetDevice(params: PageTarget<{ name: string }>): Promise<unknown>
  browserSetOffline(params: PageTarget<{ state?: string }>): Promise<unknown>
  browserSetHeaders(params: PageTarget<{ headers: string }>): Promise<unknown>
  browserSetCredentials(
    params: PageTarget<{
      user: string
      pass: string
    }>
  ): Promise<unknown>
  browserSetMedia(
    params: PageTarget<{
      colorScheme?: string
      reducedMotion?: string
    }>
  ): Promise<unknown>
  browserDownload(
    params: PageTarget<{
      selector: string
      path: string
    }>
  ): Promise<unknown>

  browserClipboardRead(params: BrowserCommandTargetParams): Promise<unknown>
  browserClipboardWrite(params: PageTarget<{ text: string }>): Promise<unknown>
  browserStorageLocalGet(params: PageTarget<{ key: string }>): Promise<unknown>
  browserStorageLocalSet(params: StorageEntry): Promise<unknown>
  browserStorageLocalClear(params: BrowserCommandTargetParams): Promise<unknown>
  browserStorageSessionGet(params: PageTarget<{ key: string }>): Promise<unknown>
  browserStorageSessionSet(params: StorageEntry): Promise<unknown>
  browserStorageSessionClear(params: BrowserCommandTargetParams): Promise<unknown>
}

/** Runtime providers supply these commands through the installed browser factory. */
export type RuntimeBrowserCommands = Readonly<BrowserPageCommands & BrowserTabCommands>
