/**
 * Which access raises an install warning, after Chromium's permission messages. Main compares
 * warnings to decide whether an update must ask again; the renderer words them. Permissions with
 * no warning in Chrome (storage, alarms, offscreen, …) map to null.
 */

export type BrowserExtensionPermissionWarning =
  | 'history'
  | 'historyWrite'
  | 'bookmarks'
  | 'clipboardRead'
  | 'clipboardWrite'
  | 'downloads'
  | 'nativeMessaging'
  | 'notifications'
  | 'privacy'
  | 'management'
  | 'proxy'
  | 'contentSettings'
  | 'geolocation'
  | 'topSites'
  | 'blockContent'
  | 'debugger'
  | 'screenCapture'
  | 'email'

export function browserExtensionPermissionWarning(
  permission: string
): BrowserExtensionPermissionWarning | null {
  switch (permission) {
    case 'tabs':
    case 'webNavigation':
    case 'declarativeNetRequestFeedback':
      return 'history'
    case 'history':
      return 'historyWrite'
    case 'bookmarks':
    case 'clipboardRead':
    case 'clipboardWrite':
    case 'downloads':
    case 'nativeMessaging':
    case 'notifications':
    case 'privacy':
    case 'management':
    case 'proxy':
    case 'contentSettings':
    case 'geolocation':
    case 'topSites':
    case 'debugger':
      return permission
    case 'declarativeNetRequest':
      return 'blockContent'
    case 'desktopCapture':
    case 'tabCapture':
      return 'screenCapture'
    case 'identity.email':
      return 'email'
    default:
      return null
  }
}

/** `*://*.example.com/*` → `example.com`; null when the pattern covers every site. */
export function browserExtensionHostLabel(pattern: string): string | null {
  if (pattern === '<all_urls>') {
    return null
  }
  const host = /^[^:]+:\/\/([^/]*)/.exec(pattern)?.[1] ?? ''
  if (host === '*' || host === '') {
    return null
  }
  return host.replace(/^\*\./, '')
}

export type BrowserExtensionHostWarning =
  | { kind: 'allSites' }
  | { kind: 'sites'; hosts: string[] }
  | null

export function browserExtensionHostWarning(
  hostPermissions: string[]
): BrowserExtensionHostWarning {
  if (hostPermissions.length === 0) {
    return null
  }
  const labels = hostPermissions.map(browserExtensionHostLabel)
  if (labels.includes(null)) {
    return { kind: 'allSites' }
  }
  return {
    kind: 'sites',
    hosts: [...new Set(labels.filter((label): label is string => label !== null))]
  }
}
