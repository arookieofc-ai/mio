import type {
  BrowserBackResult,
  BrowserCaptureStartResult,
  BrowserCaptureStopResult,
  BrowserCheckResult,
  BrowserClearResult,
  BrowserClickResult,
  BrowserConsoleResult,
  BrowserCookie,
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
  BrowserScreenshotResult,
  BrowserScrollResult,
  BrowserSelectAllResult,
  BrowserSelectResult,
  BrowserSnapshotResult,
  BrowserTabListResult,
  BrowserTabSwitchResult,
  BrowserTypeResult,
  BrowserUploadResult,
  BrowserViewportResult,
  BrowserWaitResult
} from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type {
  BrowserScreenshotOptions,
  BrowserSnapshotOptions
} from '../../../../shared/rpc-contract/browser/browser-observation-params'

export type BrowserDialogAnswer = {
  accepted: boolean
  browserPageId?: string
  checkedUrl?: string
}

export type BrowserWaitOptions = {
  selector?: string
  timeout?: number
  text?: string
  url?: string
  load?: string
  fn?: string
  state?: string
}

// Like optional parameters, optional tuple slots also accept an explicit undefined.
type CallArgs<T extends unknown[]> = {
  [P in keyof T]: T[P] | ({} extends Pick<T, P> ? undefined : never)
}

type BrowserTargetArgs<Before extends unknown[] = [], After extends unknown[] = []> = CallArgs<
  [...Before, worktreeId?: string, browserPageId?: string, ...After]
>

/** Structural contract for the optional legacy embedded-browser bridge; headless/Tauri hosts leave it null. */
export type RuntimeAgentBrowserBridge = {
  getRegisteredTabs(worktreeId?: string): Map<string, number>
  getRegisteredPageWebContentsId(browserPageId: string, worktreeId?: string): number | undefined
  getRoutedPageId(worktreeId?: string): string | null
  getActivePageId(...args: BrowserTargetArgs): string | null
  getActiveWebContentsId(): number | null
  getPageInfo(
    ...args: BrowserTargetArgs
  ): { browserPageId: string; url: string; title: string } | null
  getPageNavigationState?(browserPageId: string):
    | {
        loading: boolean
        canGoBack: boolean
        canGoForward: boolean
      }
    | undefined
  getRemoteTabFaviconUrl?(browserPageId: string): string | null | undefined
  tabWorktreeIds?(): (string | undefined)[]
  setActiveTab(webContentsId: number, worktreeId?: string): void
  tabList(worktreeId?: string): BrowserTabListResult
  tabSwitch(
    ...args: BrowserTargetArgs<[index?: number]>
  ): Promise<Omit<BrowserTabSwitchResult, 'switched'> & { switched?: number }>
  snapshot(
    ...args: BrowserTargetArgs<[], [options?: BrowserSnapshotOptions]>
  ): Promise<BrowserSnapshotResult>
  click(...args: BrowserTargetArgs<[element: string]>): Promise<BrowserClickResult>
  goto(
    ...args: BrowserTargetArgs<[url: string], [options?: { reportEffects?: boolean }]>
  ): Promise<BrowserGotoResult>
  back(...args: BrowserTargetArgs): Promise<BrowserBackResult>
  reload(...args: BrowserTargetArgs): Promise<BrowserReloadResult>
  forward(...args: BrowserTargetArgs): Promise<unknown>
  fill(...args: BrowserTargetArgs<[element: string, value: string]>): Promise<BrowserFillResult>
  type(...args: BrowserTargetArgs<[input: string]>): Promise<BrowserTypeResult>
  select(...args: BrowserTargetArgs<[element: string, value: string]>): Promise<BrowserSelectResult>
  scroll(
    ...args: BrowserTargetArgs<[direction: 'up' | 'down', amount?: number]>
  ): Promise<BrowserScrollResult>
  hover(...args: BrowserTargetArgs<[element: string]>): Promise<BrowserHoverResult>
  drag(...args: BrowserTargetArgs<[from: string, to: string]>): Promise<BrowserDragResult>
  upload(
    ...args: BrowserTargetArgs<[element: string, filePaths: string[]]>
  ): Promise<BrowserUploadResult>
  wait(...args: BrowserTargetArgs<[options?: BrowserWaitOptions]>): Promise<BrowserWaitResult>
  check(
    ...args: BrowserTargetArgs<[element: string, checked: boolean]>
  ): Promise<BrowserCheckResult>
  focus(...args: BrowserTargetArgs<[element: string]>): Promise<BrowserFocusResult>
  clear(...args: BrowserTargetArgs<[element: string]>): Promise<BrowserClearResult>
  selectAll(...args: BrowserTargetArgs<[element: string]>): Promise<BrowserSelectAllResult>
  keypress(...args: BrowserTargetArgs<[key: string]>): Promise<BrowserKeypressResult>
  dblclick(...args: BrowserTargetArgs<[element: string]>): Promise<unknown>
  scrollIntoView(...args: BrowserTargetArgs<[element: string]>): Promise<unknown>
  get(...args: BrowserTargetArgs<[what: string, selector?: string]>): Promise<unknown>
  is(...args: BrowserTargetArgs<[what: string, selector: string]>): Promise<unknown>
  find(
    ...args: BrowserTargetArgs<[locator: string, value: string, action: string, text?: string]>
  ): Promise<unknown>
  highlight(...args: BrowserTargetArgs<[selector: string]>): Promise<unknown>
  exec(...args: BrowserTargetArgs<[command: string]>): Promise<unknown>
  keyboardInsertText(...args: BrowserTargetArgs<[text: string]>): Promise<unknown>
  mouseMove(...args: BrowserTargetArgs<[x: number, y: number]>): Promise<unknown>
  mouseDown(...args: BrowserTargetArgs<[button?: string]>): Promise<unknown>
  mouseClick(
    ...args: BrowserTargetArgs<
      [x: number, y: number, button?: string],
      [radius?: number, modifiers?: ('cmd' | 'ctrl' | 'alt' | 'shift')[]]
    >
  ): Promise<unknown>
  mouseUp(...args: BrowserTargetArgs<[button?: string]>): Promise<unknown>
  mouseWheel(...args: BrowserTargetArgs<[dy: number, dx?: number]>): Promise<unknown>
  screenshot(
    ...args: BrowserTargetArgs<[options: BrowserScreenshotOptions]>
  ): Promise<BrowserScreenshotResult>
  pdf(...args: BrowserTargetArgs): Promise<BrowserPdfResult>
  fullPageScreenshot(
    ...args: BrowserTargetArgs<[format?: string]>
  ): Promise<BrowserScreenshotResult>
  captureStart(...args: BrowserTargetArgs): Promise<BrowserCaptureStartResult>
  captureStop(...args: BrowserTargetArgs): Promise<BrowserCaptureStopResult>
  consoleLog(...args: BrowserTargetArgs<[limit?: number]>): Promise<BrowserConsoleResult>
  evaluate(
    ...args: BrowserTargetArgs<[expression: string], [signal?: AbortSignal]>
  ): Promise<BrowserEvalResult>
  networkLog(...args: BrowserTargetArgs<[limit?: number]>): Promise<BrowserNetworkLogResult>
  cookieGet(...args: BrowserTargetArgs<[url?: string]>): Promise<BrowserCookieGetResult>
  cookieSet(
    ...args: BrowserTargetArgs<[cookie: Partial<BrowserCookie>]>
  ): Promise<BrowserCookieSetResult>
  cookieDelete(
    ...args: BrowserTargetArgs<[name: string, domain?: string, url?: string]>
  ): Promise<BrowserCookieDeleteResult>
  setViewport(
    ...args: BrowserTargetArgs<[width: number, height: number, scale?: number, mobile?: boolean]>
  ): Promise<BrowserViewportResult>
  setGeolocation(
    ...args: BrowserTargetArgs<[latitude: number, longitude: number, accuracy?: number]>
  ): Promise<BrowserGeolocationResult>
  interceptEnable(
    ...args: BrowserTargetArgs<[patterns?: string[]]>
  ): Promise<BrowserInterceptEnableResult>
  interceptDisable(...args: BrowserTargetArgs): Promise<BrowserInterceptDisableResult>
  interceptList(...args: BrowserTargetArgs): Promise<{ requests: unknown[] }>
  setDevice(...args: BrowserTargetArgs<[name: string]>): Promise<unknown>
  setOffline(...args: BrowserTargetArgs<[state?: string]>): Promise<unknown>
  setHeaders(...args: BrowserTargetArgs<[headers: string]>): Promise<unknown>
  setCredentials(
    user: string,
    pass: string,
    worktreeId?: string,
    browserPageId?: string
  ): Promise<unknown>
  setMedia(
    ...args: BrowserTargetArgs<[colorScheme?: string, reducedMotion?: string]>
  ): Promise<unknown>
  download(...args: BrowserTargetArgs<[selector: string, path: string]>): Promise<unknown>
  clipboardRead(...args: BrowserTargetArgs): Promise<unknown>
  clipboardWrite(...args: BrowserTargetArgs<[text: string]>): Promise<unknown>
  dialogAccept(...args: BrowserTargetArgs<[text?: string]>): Promise<BrowserDialogAnswer>
  dialogDismiss(...args: BrowserTargetArgs): Promise<BrowserDialogAnswer>
  storageLocalGet(...args: BrowserTargetArgs<[key: string]>): Promise<unknown>
  storageLocalSet(...args: BrowserTargetArgs<[key: string, value: string]>): Promise<unknown>
  storageLocalClear(...args: BrowserTargetArgs): Promise<unknown>
  storageSessionGet(...args: BrowserTargetArgs<[key: string]>): Promise<unknown>
  storageSessionSet(...args: BrowserTargetArgs<[key: string, value: string]>): Promise<unknown>
  storageSessionClear(...args: BrowserTargetArgs): Promise<unknown>
}
