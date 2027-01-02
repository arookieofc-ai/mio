// One English table for cookie import refusals: main builds the wire `reason`, the renderer translates by code.
export const BROWSER_COOKIE_IMPORT_FAILURE_COPY = {
  notAuthorized: 'Not authorized',
  profileNotFound: 'Session profile not found.',
  invalidBrowserProfile: 'Invalid browser profile name.',
  browserNotFound: 'Browser not found on this system.',
  browserProfileDatabaseMissing: 'No cookies database found for profile "{{profile}}".',
  fileUnreadable: 'Could not read the selected file.',
  fileInvalidJson: 'File is not valid JSON.',
  fileNotArray: 'Expected a JSON array of cookie objects.',
  fileEmpty: 'Cookie file is empty.',
  fileNoValidCookies: {
    one: 'No valid cookies found. {{count}} entry was skipped due to missing or invalid fields.',
    other:
      'No valid cookies found. {{count}} entries were skipped due to missing or invalid fields.'
  },
  databaseNotFound: '{{browser}} cookies database not found.',
  databaseCopyFailed: 'Could not copy {{browser}} cookies database. Try closing {{browser}} first.',
  noCookies: 'No cookies found in {{browser}}.',
  noValidCookies: 'No valid cookies found in {{browser}}.',
  allCookiesExpired: 'All {{browser}} cookies are expired.',
  encryptionKeyDenied:
    'Could not access {{browser}} encryption key. The OS may have denied access.',
  readFailed: 'Could not read {{browser}} cookies.',
  importFailed: 'Could not import cookies from {{browser}}.',
  importFailedTryClosing:
    'Could not import cookies from {{browser}}. Try closing {{browser}} first.',
  importFailedWithLog:
    'Could not import cookies from {{browser}}: {{detail}}. Details were written to {{logPath}}.',
  safariFullDiskAccess:
    'macOS denied access to Safari cookies. Grant Full Disk Access to Mio in System Settings → Privacy & Security → Full Disk Access.',
  macFullDiskAccess:
    'macOS denied access to {{browser}} cookies. Grant Full Disk Access to Mio in System Settings → Privacy & Security → Full Disk Access, then restart Mio.',
  connectionEnded:
    'The connection to this server ended during the import. Reconnect and try again.',
  serverRepaired: 'This server was re-paired during the import. Try again.',
  sshHostDisconnected:
    'This page is no longer connected through its SSH host. Reconnect and try again.',
  pageChanged: 'This page closed or changed profile during the import. Try again.'
} as const

export type BrowserCookieImportFailureCode = keyof typeof BROWSER_COOKIE_IMPORT_FAILURE_COPY

export type BrowserCookieImportFailureParams = Record<string, string | number>

/** Wire shape: `reason` stays English for older clients; `reasonDetail` is verbatim diagnostic text. */
export type BrowserCookieImportFailure = {
  ok: false
  reason: string
  reasonCode?: string
  reasonParams?: BrowserCookieImportFailureParams
  reasonDetail?: string
}
