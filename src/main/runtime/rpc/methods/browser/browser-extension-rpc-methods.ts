import { workspaceMethod } from '../method-by-permission'
import {
  ExtensionList,
  ExtensionReload
} from '../../../../../shared/rpc-contract/browser/browser-extension-params'
import { getRuntimeBrowserExtensions } from '../../../browser/installation/runtime-browser-commands-factory'

export const BROWSER_EXTENSION_METHODS = [
  workspaceMethod('browser.extensionList', ExtensionList, async (params) =>
    getRuntimeBrowserExtensions().list(params)
  ),
  workspaceMethod('browser.extensionReload', ExtensionReload, async (params) =>
    getRuntimeBrowserExtensions().reload(params)
  )
]
