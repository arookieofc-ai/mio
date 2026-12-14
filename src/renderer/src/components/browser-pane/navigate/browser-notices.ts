import type {
  BrowserPermissionDeniedEvent,
  BrowserPopupEvent
} from '../../../../../shared/browser/guest-lifecycle/browser-guest-events'
import type { BrowserLoadError } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { isChromiumCertificateErrorCode } from '../../../../../shared/browser/certificate-trust/browser-certificate-errors'
import { formatBrowserCertificateFailure } from '../../../../../shared/browser/certificate-trust/browser-certificate-failure-match'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { BROWSER_GUEST_RECOVERY_ERROR_CODE } from '../host-guest/recovery/browser-page-guest-recovery'
import {
  BROWSER_LOAD_FAILURE_COPY as COPY,
  formatBrowserLoadFailureText,
  type BrowserLoadFailureCopyId,
  type BrowserLoadFailureDescription
} from '../../../../../shared/browser/navigation/browser-load-failure'

type BrowserLoadErrorLike = BrowserLoadError | null

// Unknown Chromium permissions keep their raw name instead of disappearing behind invented copy.
function humanizePermission(permission: string): string {
  switch (permission) {
    case 'media':
      return 'camera or microphone access'
    case 'pointerLock':
      return 'pointer lock'
    case 'storage-access':
      return 'access to its own cookies and storage while embedded on this page'
    case 'top-level-storage-access':
      return 'cookie access on behalf of an embedded site'
    case 'geolocation':
      return 'your location'
    case 'idle-detection':
      return 'permission to detect when you are idle'
    case 'display-capture':
      return 'permission to capture your screen'
    case 'window-management':
      return 'screen information and multi-screen window placement'
    case 'keyboardLock':
      return 'permission to capture keyboard input'
    case 'openExternal':
      return 'permission to open a link outside Mio'
    case 'fileSystem':
      return 'access to your files or folders'
    case 'hid':
      return 'access to a connected human interface device'
    case 'usb':
      return 'access to a USB device'
    case 'serial':
      return 'access to a serial device'
    case 'midi':
      return 'access to your MIDI devices'
    case 'midiSysex':
      return 'access to system-exclusive MIDI messages'
    case 'mediaKeySystem':
      return 'access to protected media playback'
    case 'speaker-selection':
      return 'permission to choose an audio output device'
    default:
      return permission
  }
}

export function formatPermissionNotice(event: BrowserPermissionDeniedEvent): string {
  const target = event.origin === 'unknown' ? 'this page' : event.origin
  return `${target} asked for ${humanizePermission(event.permission)}, and Mio denied it.`
}

export function formatPopupNotice(event: BrowserPopupEvent): string | null {
  const target = event.origin === 'unknown' ? 'A site' : event.origin
  if (event.action === 'opened-in-mio') {
    return null
  }
  if (event.action === 'opened-external') {
    return `${target} opened a new window in your default browser.`
  }
  return `${target} tried to open a popup Mio does not support here.`
}

export function formatByteCount(bytes: number | null): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) {
    return null
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unitIndex = 0
  while (Math.round(value) >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(Math.round(value * 10) >= 100 ? 0 : 1)} ${units[unitIndex]}`
}

export function formatLoadFailureTitle(
  loadError: BrowserLoadError,
  failure: BrowserLoadFailureDescription,
  t: Translate = translate
): string {
  if (isChromiumCertificateErrorCode(loadError.code)) {
    return t('browser.loadFailure.connectionNotSecure', "Connection isn't secure")
  }
  if (loadError.code === BROWSER_GUEST_RECOVERY_ERROR_CODE) {
    return t('browser.guestRecovery.title', 'Browser page stopped')
  }
  return formatLoadFailureNetworkText(loadError, failure).title
}

export function formatLoadFailureDescription(
  loadError: BrowserLoadError,
  failure: BrowserLoadFailureDescription,
  sshRouted = false,
  t: Translate = translate
): string | null {
  if (loadError.code === BROWSER_GUEST_RECOVERY_ERROR_CODE) {
    return loadError.description
  }
  if (isChromiumCertificateErrorCode(loadError.code)) {
    return formatBrowserCertificateFailure(loadError.code, failure.host ?? 'this address', t)
  }
  if (sshRouted && failure.kind === 'not-running') {
    return t('browser.loadFailure.notRunningSshDescription', COPY.notRunningSshDescription)
  }
  if (sshRouted && failure.kind === 'other') {
    return t(
      'browser.loadFailure.sshRoutedHint',
      "This page browses through the workspace's SSH host — the host may be disconnected or unable to reach this site."
    )
  }
  return formatLoadFailureNetworkText(loadError, failure).description
}

function renderLoadFailurePiece(id: BrowserLoadFailureCopyId, values: { host: string }): string {
  if (id === 'otherTitle') {
    return translate('browser.loadFailure.cantReachHost', "Can't reach {{value0}}", {
      value0: values.host
    })
  }
  if (id === 'otherTitleWithoutHost') {
    return translate('browser.loadFailure.cantLoadPage', COPY.otherTitleWithoutHost)
  }
  const fallback = COPY[id]
  return fallback.includes('{{')
    ? translate(`browser.loadFailure.${id}`, fallback, values)
    : translate(`browser.loadFailure.${id}`, fallback)
}

export function translateLoadFailurePiece(id: BrowserLoadFailureCopyId): string {
  return renderLoadFailurePiece(id, { host: '' })
}

function formatLoadFailureNetworkText(
  loadError: BrowserLoadError,
  failure: BrowserLoadFailureDescription
): { title: string; description: string | null } {
  return formatBrowserLoadFailureText(loadError, failure, renderLoadFailurePiece)
}

export function isCertificateLoadError(loadError: BrowserLoadErrorLike): boolean {
  return Boolean(loadError && isChromiumCertificateErrorCode(loadError.code))
}
