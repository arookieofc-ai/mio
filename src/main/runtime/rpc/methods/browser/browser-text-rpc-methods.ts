import { workspaceMethod } from '../method-by-permission'
import { assertRpcClipboardTextWriteWithinLimit } from '../../clipboard/rpc-clipboard-text-validation'
import {
  Fill,
  KeyboardInsert,
  Type
} from '../../../../../shared/rpc-contract/browser/browser-params'

export const BROWSER_TEXT_METHODS = [
  workspaceMethod('browser.fill', Fill, async (params, { runtime }) => {
    await assertRpcClipboardTextWriteWithinLimit(params.value)
    return runtime.browserFill(params)
  }),
  workspaceMethod('browser.type', Type, async (params, { runtime }) => {
    await assertRpcClipboardTextWriteWithinLimit(params.input)
    return runtime.browserType(params)
  }),
  workspaceMethod('browser.keyboardInsertText', KeyboardInsert, async (params, { runtime }) => {
    await assertRpcClipboardTextWriteWithinLimit(params.text)
    return runtime.browserKeyboardInsertText(params)
  })
]
