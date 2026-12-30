import type { MioCloudTeamPolicy } from './mio-cloud-team-policy'

export type MioCloudCapabilityFlags = Record<string, boolean>

export type MioProductEdition = 'core' | 'enterprise'

export const MIO_PRODUCT_EDITION_CORE: MioProductEdition = 'core'
export const MIO_PRODUCT_EDITION_ENTERPRISE: MioProductEdition = 'enterprise'

export const MIO_CAPABILITY_KEYS = {
  remoteRuntime: 'remote.runtime',
  mobileRelay: 'mobile.relay',
  personalBots: 'bots.personal',
  sharedBots: 'bots.shared',
  organization: 'org.management',
  singleSignOn: 'org.sso',
  scim: 'org.scim',
  audit: 'org.audit',
  deviceReporting: 'org.deviceReporting',
  pluginPolicy: 'org.pluginPolicy',
  selfHosted: 'org.selfHosted'
} as const

export type MioCapabilityKey = (typeof MIO_CAPABILITY_KEYS)[keyof typeof MIO_CAPABILITY_KEYS]

export const MIO_ENTERPRISE_CAPABILITY_KEYS = [
  MIO_CAPABILITY_KEYS.sharedBots,
  MIO_CAPABILITY_KEYS.organization,
  MIO_CAPABILITY_KEYS.singleSignOn,
  MIO_CAPABILITY_KEYS.scim,
  MIO_CAPABILITY_KEYS.audit,
  MIO_CAPABILITY_KEYS.deviceReporting,
  MIO_CAPABILITY_KEYS.pluginPolicy,
  MIO_CAPABILITY_KEYS.selfHosted
] as const satisfies readonly MioCapabilityKey[]

export type MioCapabilityGrants = Record<string, boolean>

export type MioCapabilityDocument = {
  edition: MioProductEdition
  grants: MioCapabilityGrants
  issuedAt: number
  expiresAt?: number
  orgId?: string
  policyVersion?: string
}

/** A safe, compact view of the contract for status surfaces and remote clients. */
export type MioCapabilitySummary = {
  contract: 'legacy' | 'v1'
  edition: MioProductEdition
  granted: string[]
  expired: boolean
  orgMatches: boolean
  issuedAt?: number
  expiresAt?: number
  orgId?: string
  policyVersion?: string
}

export type MioCloudCapabilities = {
  flags: MioCloudCapabilityFlags
  refreshedAt: number
  refreshedAtSource?: 'server' | 'fallback'
  receivedAt?: number
  /** New capability contract fields are optional while older sessions migrate. */
  edition?: MioProductEdition
  grants?: MioCapabilityGrants
  issuedAt?: number
  expiresAt?: number
  orgId?: string
  policyVersion?: string
  teamPolicy?: MioCloudTeamPolicy
  /** The web console's https origin, as auth advertises it (its ticket URLs land there). */
  consoleOrigin?: string
}

/** Feishu/Lark connector off switch: on when absent, off for an account Mio Cloud sends false to. */
export const MIO_CLOUD_LARK_CONNECTOR_FLAG = 'bots.larkConnector'

/** Telegram connector off switch: on when absent, off for an account Mio Cloud sends false to. */
export const MIO_CLOUD_TELEGRAM_CONNECTOR_FLAG = 'bots.telegramConnector'

export function normalizeMioCapabilityDocument(
  value: unknown,
  fallbackIssuedAt = Date.now()
): MioCapabilityDocument {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      edition: MIO_PRODUCT_EDITION_CORE,
      grants: {},
      issuedAt: fallbackIssuedAt
    }
  }

  const record = value as Record<string, unknown>
  const edition =
    record.edition === MIO_PRODUCT_EDITION_ENTERPRISE
      ? MIO_PRODUCT_EDITION_ENTERPRISE
      : MIO_PRODUCT_EDITION_CORE
  const grants: MioCapabilityGrants = {}
  if (record.grants && typeof record.grants === 'object' && !Array.isArray(record.grants)) {
    for (const [key, grant] of Object.entries(record.grants)) {
      if (typeof grant === 'boolean') {
        grants[key] = grant
      }
    }
  }
  const issuedAt = finiteNumber(record.issuedAt) ?? fallbackIssuedAt
  const expiresAt = finiteNumber(record.expiresAt)
  const orgId = nonEmptyString(record.orgId)
  const policyVersion = nonEmptyString(record.policyVersion)

  return {
    edition,
    grants,
    issuedAt,
    ...(expiresAt === undefined ? {} : { expiresAt }),
    ...(orgId === undefined ? {} : { orgId }),
    ...(policyVersion === undefined ? {} : { policyVersion })
  }
}

export function getMioCapabilityDocument(
  capabilities: MioCloudCapabilities | undefined
): MioCapabilityDocument {
  return normalizeMioCapabilityDocument(capabilities, capabilities?.refreshedAt ?? Date.now())
}

export function hasMioCapabilityContract(capabilities: MioCloudCapabilities | undefined): boolean {
  return (
    capabilities?.edition !== undefined ||
    capabilities?.grants !== undefined ||
    capabilities?.issuedAt !== undefined ||
    capabilities?.expiresAt !== undefined
  )
}

export function hasMioCapabilityContractFields(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const record = value as Record<string, unknown>
  return ['edition', 'grants', 'issuedAt', 'expiresAt'].some((key) => record[key] !== undefined)
}

/** Compares authorization fields while ignoring refresh timestamps and legacy flags. */
export function mioCapabilityContractChanged(
  previous: MioCloudCapabilities | undefined,
  next: MioCloudCapabilities | undefined
): boolean {
  return capabilityContractSnapshot(previous) !== capabilityContractSnapshot(next)
}

/** Keeps a newer contract when a rolling deployment answers with a legacy capability payload. */
export function retainMioCapabilityContract(
  previous: MioCloudCapabilities | undefined,
  incoming: MioCloudCapabilities
): MioCloudCapabilities {
  if (!previous || !hasMioCapabilityContract(previous) || hasMioCapabilityContract(incoming)) {
    return incoming
  }
  return {
    ...incoming,
    edition: previous.edition,
    grants: previous.grants,
    ...(previous.issuedAt === undefined ? {} : { issuedAt: previous.issuedAt }),
    ...(previous.expiresAt === undefined ? {} : { expiresAt: previous.expiresAt }),
    ...(previous.orgId === undefined ? {} : { orgId: previous.orgId }),
    ...(previous.policyVersion === undefined ? {} : { policyVersion: previous.policyVersion })
  }
}

export function summarizeMioCapabilities(
  capabilities: MioCloudCapabilities | undefined,
  now = Date.now(),
  activeOrgId?: string
): MioCapabilitySummary {
  const contract = hasMioCapabilityContract(capabilities)
  const document = getMioCapabilityDocument(capabilities)
  const granted = contract
    ? Object.entries(document.grants)
        .filter(
          ([key, value]) =>
            value === true &&
            (document.edition === MIO_PRODUCT_EDITION_ENTERPRISE || !isEnterpriseMioCapability(key))
        )
        .map(([key]) => key)
        .sort()
    : []
  return {
    contract: contract ? 'v1' : 'legacy',
    edition: document.edition,
    granted,
    expired: contract && isMioCapabilityDocumentExpired(document, now),
    orgMatches: !contract || mioCapabilityDocumentMatchesOrg(capabilities, activeOrgId),
    ...(contract
      ? {
          issuedAt: document.issuedAt,
          ...(document.expiresAt === undefined ? {} : { expiresAt: document.expiresAt }),
          ...(document.orgId === undefined ? {} : { orgId: document.orgId }),
          ...(document.policyVersion === undefined ? {} : { policyVersion: document.policyVersion })
        }
      : {})
  }
}

export function mioCapabilityDocumentMatchesOrg(
  capabilities: MioCloudCapabilities | undefined,
  orgId: string | undefined
): boolean {
  const capabilityOrgId = getMioCapabilityDocument(capabilities).orgId
  return capabilityOrgId === undefined || capabilityOrgId === orgId
}

export function hasMioCapability(
  capabilities: MioCloudCapabilities | undefined,
  key: MioCapabilityKey | string,
  now = Date.now()
): boolean {
  const document = getMioCapabilityDocument(capabilities)
  return (
    !isMioCapabilityDocumentExpired(document, now) &&
    (document.edition === MIO_PRODUCT_EDITION_ENTERPRISE || !isEnterpriseMioCapability(key)) &&
    document.grants[key] === true
  )
}

function isEnterpriseMioCapability(key: string): boolean {
  return (MIO_ENTERPRISE_CAPABILITY_KEYS as readonly string[]).includes(key)
}

function capabilityContractSnapshot(capabilities: MioCloudCapabilities | undefined): string {
  if (!hasMioCapabilityContract(capabilities)) {
    return 'legacy'
  }
  const grants = Object.entries(capabilities?.grants ?? {}).sort(([left], [right]) =>
    left.localeCompare(right)
  )
  return JSON.stringify({
    edition: capabilities?.edition,
    grants,
    issuedAt: capabilities?.issuedAt,
    expiresAt: capabilities?.expiresAt,
    orgId: capabilities?.orgId,
    policyVersion: capabilities?.policyVersion
  })
}

export function isMioCapabilityDocumentExpired(
  document: Pick<MioCapabilityDocument, 'expiresAt'>,
  now = Date.now()
): boolean {
  return document.expiresAt !== undefined && document.expiresAt <= now
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}
