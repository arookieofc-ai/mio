// The Mio web console, where team and admin settings are managed. The desktop only links to it;
// main opens the page in the system browser through a single-use ticket URL from auth.
import type { MioProfileAuthStatus } from './mio-profiles/mio-profiles'
import {
  hasMioCapability,
  hasMioCapabilityContract,
  mioCapabilityDocumentMatchesOrg,
  MIO_CAPABILITY_KEYS,
  type MioCloudCapabilities
} from './mio-profiles/mio-cloud-capabilities'

/** The capability auth sets for accounts that can use the web console. */
export const MIO_CLOUD_CONSOLE_CAPABILITY = MIO_CAPABILITY_KEYS.organization
export const MIO_CLOUD_CONSOLE_LEGACY_FLAG = 'billing'

const MIO_CLOUD_CONSOLE_SECTIONS = ['home'] as const
export type MioCloudConsoleSection = (typeof MIO_CLOUD_CONSOLE_SECTIONS)[number]

export type MioCloudConsoleOpenArgs = { section: MioCloudConsoleSection }

export type MioCloudConsoleOpenResult =
  /** `ticketError`: a signed-in desktop's ticket failed or pointed off the allowed origins. */
  | { status: 'opened'; signedIn: boolean; ticketError?: 'failed' | 'rejected' }
  | { status: 'unconfigured' }
  | { status: 'failed'; error: string }

export function hasMioCloudConsoleCapability(
  capabilities: MioCloudCapabilities | undefined,
  orgId?: string
): boolean {
  if (hasMioCapabilityContract(capabilities)) {
    return (
      mioCapabilityDocumentMatchesOrg(capabilities, orgId) &&
      hasMioCapability(capabilities, MIO_CLOUD_CONSOLE_CAPABILITY)
    )
  }
  return capabilities?.flags[MIO_CLOUD_CONSOLE_LEGACY_FLAG] === true
}

/** UI only: the console re-checks access server side. */
export function isMioCloudConsoleAvailable(auth: MioProfileAuthStatus | null): boolean {
  return (
    auth?.state === 'connected' &&
    hasMioCloudConsoleCapability(auth.capabilities, auth.cloud?.activeOrgId)
  )
}
