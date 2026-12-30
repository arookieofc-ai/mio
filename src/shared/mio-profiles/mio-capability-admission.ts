import {
  getMioCapabilityDocument,
  hasMioCapability,
  isMioCapabilityDocumentExpired,
  mioCapabilityDocumentMatchesOrg,
  MIO_ENTERPRISE_CAPABILITY_KEYS,
  type MioCloudCapabilities
} from './mio-cloud-capabilities'

export const MIO_CAPABILITY_DENIED_CODE = 'mio_capability_denied'

export type MioCapabilityDenialReason = 'missing' | 'expired' | 'edition' | 'org'

export class MioCapabilityDeniedError extends Error {
  readonly code = MIO_CAPABILITY_DENIED_CODE

  constructor(
    readonly capability: string,
    readonly reason: MioCapabilityDenialReason
  ) {
    super(`${MIO_CAPABILITY_DENIED_CODE}:${capability}:${reason}`)
    this.name = 'MioCapabilityDeniedError'
  }
}

export function mioCapabilityDenialReason(
  capabilities: MioCloudCapabilities | undefined,
  key: string,
  now = Date.now()
): MioCapabilityDenialReason | undefined {
  const document = getMioCapabilityDocument(capabilities)
  if (isMioCapabilityDocumentExpired(document, now)) {
    return 'expired'
  }
  if (
    document.edition !== 'enterprise' &&
    MIO_ENTERPRISE_CAPABILITY_KEYS.some((capability) => capability === key)
  ) {
    return 'edition'
  }
  return hasMioCapability(capabilities, key, now) ? undefined : 'missing'
}

export function assertMioCapability(
  capabilities: MioCloudCapabilities | undefined,
  key: string,
  now = Date.now()
): void {
  const reason = mioCapabilityDenialReason(capabilities, key, now)
  if (reason) {
    throw new MioCapabilityDeniedError(key, reason)
  }
}

export function assertMioCapabilityForOrg(
  capabilities: MioCloudCapabilities | undefined,
  key: string,
  orgId: string | undefined,
  now = Date.now()
): void {
  if (!mioCapabilityDocumentMatchesOrg(capabilities, orgId)) {
    throw new MioCapabilityDeniedError(key, 'org')
  }
  assertMioCapability(capabilities, key, now)
}
