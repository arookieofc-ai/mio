import { join } from 'node:path'
import type { BrowserUserAgentMode } from '../../../../shared/browser/identity/browser-user-agent-mode'

/** Read synchronously before Electron ready: worker identity uses a process-global default. */
export const BROWSER_IDENTITY_MODE_FILE = 'browser-identity-mode.json'
export const BROWSER_IDENTITY_MODE_VERSION = 1

export type BrowserIdentityModeRecord = {
  version: typeof BROWSER_IDENTITY_MODE_VERSION
  mode: BrowserUserAgentMode
  explicitSelection: boolean
  // Kept for older builds that reject records missing boolean migrationNoticePending.
  migrationNoticePending: false
}

export function browserIdentityModeRecordPath(userDataPath: string): string {
  return join(userDataPath, BROWSER_IDENTITY_MODE_FILE)
}
