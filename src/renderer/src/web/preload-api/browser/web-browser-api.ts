import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type { BrowserCapabilities } from '../../../../../shared/desktop-api/api/browser/browser-api'
import { translate } from '@/i18n/i18n'
import { isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform, noopUnsubscribe } from '../web-storage'

function extensionsUnsupportedResult(): { ok: false; error: string } {
  if (isTauriNativeHost()) {
    return {
      ok: false,
      error: translate(
        'settings.browser.extensions.tauriUnsupported',
        'Browser extensions are not supported in the Tauri WebView.'
      )
    }
  }
  return {
    ok: false,
    error: translate(
      'settings.browser.extensions.desktopOnly',
      'Browser extensions run only in the Mio desktop app.'
    )
  }
}

function webBrowserCapabilities(): BrowserCapabilities {
  return {
    platform: getBrowserPlatform(),
    supportsCdp: false,
    supportsHttpAuth: false,
    supportsCertificateBypass: false,
    supportsCookieImport: false,
    supportsSafariCookieImport: false,
    supportsExtensions: false,
    supportsPasswords: false,
    supportsSitePermissions: false,
    supportsScriptEval: false,
    supportsForceReload: false,
    supportsSelectionScreenshot: false,
    supportsViewportOverride: false
  }
}

export function createBrowserApi(): NonNullable<Partial<PreloadApi>['browser']> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a partial stub; withFallback in web-preload-api answers every browser member it omits.
  return {
    getCapabilities: () => Promise.resolve(webBrowserCapabilities()),
    preparePageAttach: () => Promise.reject(new Error('Browser pages require desktop')),
    reportGuestVisibility: () => {},
    refuseGuestIdleDiscard: () => {},
    onGuestIdleDiscardDue: () => () => {},
    reserveGuestDiscard: () => false,
    acknowledgeGuestRemoval: async () => false,
    registerGuest: () => Promise.resolve(false),
    isGuestRegistered: () => Promise.resolve(false),
    repairGuestRegistration: () => Promise.resolve(false),
    unregisterGuest: () => Promise.resolve(),
    getGuestDiscardProtection: () => Promise.resolve(null),
    onGuestDiscardProtectionChanged: () => () => {},
    openDevTools: () => Promise.resolve(false),
    setViewportOverride: () => Promise.resolve(false),
    reportViewportScrollState: () => {},
    setAnnotationViewportBridge: () => Promise.resolve(false),
    // A web client never hosts pages, so it has no lease to publish over.
    publishClientPageMetadata: () => Promise.resolve({ status: 'refused' as const }),
    onGuestLoadFailed: () => noopUnsubscribe,
    onCertificateFailureChanged: () => noopUnsubscribe,
    proceedCertificate: () => Promise.resolve({ ok: false, reason: 'missing' }),
    onPermissionDenied: () => noopUnsubscribe,
    onPopup: () => noopUnsubscribe,
    onDownloadRequested: () => noopUnsubscribe,
    onDownloadProgress: () => noopUnsubscribe,
    onDownloadFinished: () => noopUnsubscribe,
    onContextMenuRequested: () => noopUnsubscribe,
    onTargetUrlChanged: () => noopUnsubscribe,
    onContextMenuDismissed: () => noopUnsubscribe,
    onNavigationUpdate: () => noopUnsubscribe,
    onActivateView: () => noopUnsubscribe,
    onPaneFocus: () => noopUnsubscribe,
    onOpenLinkInMioTab: () => noopUnsubscribe,
    cancelDownload: () => Promise.resolve(false),
    setGrabMode: () =>
      Promise.resolve({
        ok: false,
        error: translate(
          'auto.web.web.preload.api.31bea294d5',
          'Grab mode is unavailable in the web client.'
        )
      }),
    awaitGrabSelection: () =>
      Promise.resolve({
        ok: false,
        error: translate(
          'auto.web.web.preload.api.31bea294d5',
          'Grab mode is unavailable in the web client.'
        )
      }),
    cancelGrab: () => Promise.resolve(false),
    captureSelectionScreenshot: () =>
      Promise.resolve({
        ok: false,
        error: translate(
          'auto.web.web.preload.api.8dfcb7a351',
          'Selection screenshots are unavailable in the web client.'
        )
      }),
    extractHoverPayload: () =>
      Promise.resolve({
        ok: false,
        error: translate(
          'auto.web.web.preload.api.275a776357',
          'Hover extraction is unavailable in the web client.'
        )
      }),
    onGrabModeToggle: () => noopUnsubscribe,
    onGrabActionShortcut: () => noopUnsubscribe,
    onGuestEscape: () => noopUnsubscribe,
    sessionListProfiles: () => Promise.resolve([]),
    sessionGetDefaultProfile: () => Promise.resolve(null),
    sessionSetDefaultProfile: () => Promise.resolve(null),
    onSessionProfilesChanged: () => noopUnsubscribe,
    // Web clients render remote workspaces through the server; no local SSH routing exists.
    prepareSshWorkspacePartition: () =>
      Promise.reject(new Error('browser_local_route_unavailable')),
    sessionCreateProfile: () => Promise.resolve(null),
    sessionDeleteProfile: () => Promise.resolve(false),
    sessionImportCookies: () =>
      Promise.resolve({
        ok: false,
        summary: null,
        error: translate(
          'auto.web.web.preload.api.67ec964791',
          'Cookie import is unavailable in the web client.'
        )
      }),
    sessionImportCookiesForClientHost: () => Promise.resolve(null),
    sessionResolvePartition: () => Promise.resolve(null),
    sessionDetectBrowsers: () => Promise.resolve([]),
    sessionDetectBrowsersForClientHost: () => Promise.resolve(null),
    sessionImportFromBrowserForClientHost: () => Promise.resolve(null),
    sessionClientRouteImportSources: () => Promise.resolve({}),
    sessionImportFromBrowser: () =>
      Promise.resolve({
        ok: false,
        summary: null,
        error: translate(
          'auto.web.web.preload.api.67ec964791',
          'Cookie import is unavailable in the web client.'
        )
      }),
    sessionGoogleCookieClearTarget: () => Promise.resolve(null),
    sessionClearGoogleCookies: () => Promise.resolve('unverified' as const),
    sessionClearDefaultCookies: () => Promise.resolve(false),
    sitePermissionsList: () => Promise.resolve([]),
    sitePermissionsSet: () => Promise.resolve([]),
    notifyActiveTabChanged: () => Promise.resolve(false),
    extensionsList: () => Promise.resolve({ active: false, extensions: [] }),
    extensionsSetEnabled: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsRemove: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsLoadUnpacked: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsReload: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsOpenOptions: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsReviewUpdate: () => Promise.resolve(extensionsUnsupportedResult()),
    onExtensionsChanged: () => noopUnsubscribe,
    extensionsToolbarState: () => Promise.resolve(null),
    extensionsSetPinned: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsActivateAction: () => Promise.resolve(extensionsUnsupportedResult()),
    extensionsPageIcon: () => Promise.resolve(null),
    onExtensionsToolbarChanged: () => noopUnsubscribe,
    onExtensionsPopupRequested: () => noopUnsubscribe,
    onRequestTabActivate: () => noopUnsubscribe,
    replyTabActivate: () => {},
    extensionsInstallFromWebStore: () =>
      Promise.resolve({ status: 'failed', error: extensionsUnsupportedResult().error }),
    onExtensionInstallPrompt: () => noopUnsubscribe,
    onExtensionInstallPromptClosed: () => noopUnsubscribe,
    respondExtensionInstallPrompt: () => Promise.resolve(false),
    extensionsContextMenuClick: () => Promise.resolve(false),
    extensionsActionContextMenu: () => Promise.resolve(null)
  } as unknown as NonNullable<Partial<PreloadApi>['browser']>
}

export function createEmulatorApi(): NonNullable<Partial<PreloadApi>['emulator']> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a partial stub; withFallback in web-preload-api answers every emulator member it omits.
  return {
    onPaneFocus: () => noopUnsubscribe,
    onAutoAttach: () => noopUnsubscribe,
    startFrameStream: () => Promise.reject(new Error('Mobile emulator is unavailable on web.')),
    stopFrameStream: () => Promise.resolve(),
    startVideoStream: () => Promise.reject(new Error('Mobile emulator is unavailable on web.')),
    stopVideoStream: () => Promise.resolve(),
    onFrameStreamFrame: () => noopUnsubscribe,
    onFrameStreamError: () => noopUnsubscribe
  } as unknown as NonNullable<Partial<PreloadApi>['emulator']>
}
