import { workspaceMethod } from '../method-by-permission'
import { BrowserIdentitySet } from '../../../../../shared/rpc-contract/browser/browser-identity-params'
import {
  getBrowserIdentityModeStatus,
  setBrowserIdentityMode
} from '../../../../browser/identity/mode/browser-identity-mode-store'

// Process identity has no BrowserTarget and does not drive pages, so keep it separate from browser-core.
export const BROWSER_IDENTITY_METHODS = [
  workspaceMethod('browser.identity.get', null, () => getBrowserIdentityModeStatus()),
  workspaceMethod('browser.identity.set', BrowserIdentitySet, async ({ mode, reset }) =>
    setBrowserIdentityMode(mode, { reset })
  )
] as const
