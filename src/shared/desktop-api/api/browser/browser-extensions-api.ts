import type {
  BrowserExtensionActionResult,
  BrowserExtensionListResult
} from '../../../browser/extensions/browser-extension-types'

export type BrowserExtensionsApi = {
  extensionsList: (args: { profileId: string }) => Promise<BrowserExtensionListResult>
  extensionsSetEnabled: (args: {
    profileId: string
    extensionId: string
    enabled: boolean
  }) => Promise<BrowserExtensionActionResult>
  extensionsRemove: (args: {
    profileId: string
    extensionId: string
  }) => Promise<BrowserExtensionActionResult>
  extensionsLoadUnpacked: (args: {
    profileId: string
    directory: string
  }) => Promise<BrowserExtensionActionResult>
  /** Re-copies an unpacked extension's folder and restarts it in every profile. */
  extensionsReload: (args: {
    profileId: string
    extensionId: string
  }) => Promise<BrowserExtensionActionResult>
  extensionsOpenOptions: (args: {
    profileId: string
    extensionId: string
  }) => Promise<BrowserExtensionActionResult>
  /** Asks about a held store update's new access, then installs it. */
  extensionsReviewUpdate: (args: {
    profileId: string
    extensionId: string
  }) => Promise<BrowserExtensionActionResult>
  /** Installs, updates, removals, load errors or held updates changed; refetch the list. */
  onExtensionsChanged: (callback: () => void) => () => void
}
