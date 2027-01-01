import type { Merged } from '../../desktop-contracts'
import type {
  BrowserExtensionActionResult,
  BrowserExtensionListResult
} from '../../../browser/extensions/browser-extension-types'

type ExtensionTarget = {
  profileId: string
  extensionId: string
}

type ExtensionAction = (args: ExtensionTarget) => Promise<BrowserExtensionActionResult>

export type BrowserExtensionsApi = {
  extensionsList: (args: { profileId: string }) => Promise<BrowserExtensionListResult>
  extensionsSetEnabled: (
    args: Merged<ExtensionTarget & { enabled: boolean }>
  ) => Promise<BrowserExtensionActionResult>
  extensionsRemove: ExtensionAction
  extensionsLoadUnpacked: (args: {
    profileId: string
    directory: string
  }) => Promise<BrowserExtensionActionResult>
  /** Re-copies an unpacked extension's folder and restarts it in every profile. */
  extensionsReload: ExtensionAction
  extensionsOpenOptions: ExtensionAction
  /** Asks about a held store update's new access, then installs it. */
  extensionsReviewUpdate: ExtensionAction
  /** Installs, updates, removals, load errors or held updates changed; refetch the list. */
  onExtensionsChanged: (callback: () => void) => () => void
}
