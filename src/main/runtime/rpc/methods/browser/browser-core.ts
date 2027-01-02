import { BROWSER_EXTENSION_METHODS } from './browser-extension-rpc-methods'
import { workspaceCall, workspaceMethod } from '../method-by-permission'
import {
  BrowserTarget,
  ExpectUrlBrowserTarget
} from '../../../../../shared/rpc-contract/rpc-param-primitives'
import {
  Check,
  Drag,
  Element,
  Eval,
  Exec,
  Find,
  FullScreenshot,
  Get,
  Goto,
  Highlight,
  Is,
  Keypress,
  LimitParam,
  Scroll,
  Select,
  SelectorPath,
  TabCurrent,
  TabClose,
  TabList,
  TabShow,
  TabSwitch,
  Upload,
  Wait
} from '../../../../../shared/rpc-contract/browser/browser-params'
import * as browserObservationParams from '../../../../../shared/rpc-contract/browser/browser-observation-params'
import {
  BrowserOpenUrlParams,
  BrowserTabCreateParams
} from '../../../../../shared/rpc-contract/browser/browser-tab-create-params'
import { BROWSER_TEXT_METHODS } from './browser-text-rpc-methods'
import { BROWSER_PROFILE_METHODS } from './browser-profile-rpc-methods'
import { CertificateProceed } from '../../../../../shared/rpc-contract/browser/browser-core-params'

export const BROWSER_CORE_METHODS = [
  workspaceCall('browser.snapshot', browserObservationParams.Snapshot, 'browserSnapshot'),
  workspaceCall('browser.click', Element, 'browserClick'),
  workspaceCall('browser.goto', Goto, 'browserGoto'),
  workspaceCall('browser.certificate.proceed', CertificateProceed, 'browserProceedCertificate'),
  ...BROWSER_TEXT_METHODS,
  workspaceCall('browser.select', Select, 'browserSelect'),
  workspaceCall('browser.scroll', Scroll, 'browserScroll'),
  workspaceCall('browser.back', ExpectUrlBrowserTarget, 'browserBack'),
  workspaceCall('browser.reload', ExpectUrlBrowserTarget, 'browserReload'),
  workspaceCall('browser.screenshot', browserObservationParams.Screenshot, 'browserScreenshot'),
  workspaceMethod('browser.eval', Eval, async (params, { runtime, signal }) =>
    runtime.browserEval(params, signal)
  ),
  workspaceCall('browser.tabList', TabList, 'browserTabList'),
  workspaceCall('browser.tabShow', TabShow, 'browserTabShow'),
  workspaceCall('browser.tabCurrent', TabCurrent, 'browserTabCurrent'),
  workspaceCall('browser.tabAnnotations', BrowserTarget, 'browserTabAnnotations'),
  workspaceCall('browser.tabSwitch', TabSwitch, 'browserTabSwitch'),
  workspaceMethod(
    'browser.tabCreate',
    BrowserTabCreateParams,
    async (params, { runtime, pairedDeviceId, clientKind, signal }) =>
      pairedDeviceId
        ? runtime.browserTabCreate(params, { pairedDeviceId, clientKind, signal })
        : runtime.browserTabCreate(params, { clientKind, signal })
  ),
  workspaceMethod('browser.openUrl', BrowserOpenUrlParams, async (params, { runtime, signal }) =>
    runtime.browserOpenUrlOnClient(params, { signal })
  ),
  workspaceCall('browser.tabClose', TabClose, 'browserTabClose'),
  ...BROWSER_PROFILE_METHODS,
  ...BROWSER_EXTENSION_METHODS,
  workspaceCall('browser.hover', Element, 'browserHover'),
  workspaceCall('browser.drag', Drag, 'browserDrag'),
  workspaceCall('browser.upload', Upload, 'browserUpload'),
  workspaceCall('browser.wait', Wait, 'browserWait'),
  workspaceCall('browser.check', Check, 'browserCheck'),
  workspaceCall('browser.focus', Element, 'browserFocus'),
  workspaceCall('browser.clear', Element, 'browserClear'),
  workspaceCall('browser.selectAll', Element, 'browserSelectAll'),
  workspaceCall('browser.keypress', Keypress, 'browserKeypress'),
  workspaceCall('browser.pdf', BrowserTarget, 'browserPdf'),
  workspaceCall('browser.fullScreenshot', FullScreenshot, 'browserFullScreenshot'),
  workspaceCall('browser.dblclick', Element, 'browserDblclick'),
  workspaceCall('browser.forward', ExpectUrlBrowserTarget, 'browserForward'),
  workspaceCall('browser.scrollIntoView', Element, 'browserScrollIntoView'),
  workspaceCall('browser.get', Get, 'browserGet'),
  workspaceCall('browser.is', Is, 'browserIs'),
  workspaceCall('browser.find', Find, 'browserFind'),
  workspaceCall('browser.console', LimitParam, 'browserConsoleLog'),
  workspaceCall('browser.network', LimitParam, 'browserNetworkLog'),
  workspaceCall('browser.exec', Exec, 'browserExec'),
  workspaceCall('browser.capture.start', BrowserTarget, 'browserCaptureStart'),
  workspaceCall('browser.capture.stop', BrowserTarget, 'browserCaptureStop'),
  workspaceCall('browser.download', SelectorPath, 'browserDownload'),
  workspaceCall('browser.highlight', Highlight, 'browserHighlight')
]
