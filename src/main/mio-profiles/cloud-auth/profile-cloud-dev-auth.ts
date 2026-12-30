import { randomUUID } from 'node:crypto'
import type {
  MioCloudCapabilities,
  MioCloudOrgSummary
} from '../../../shared/mio-profiles/mio-profiles'
import {
  MIO_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_ENTERPRISE
} from '../../../shared/mio-profiles/mio-cloud-capabilities'
import type { MioCloudSessionExchangeResponse } from '../cloud-session/profile-cloud-session-exchange'

const DEV_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

function cleanEnvString(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim()
  return trimmed || fallback
}

function defaultDevOrganizations(): MioCloudOrgSummary[] {
  return [
    { orgId: 'dev-personal', name: 'Personal', role: 'Owner' },
    { orgId: 'dev-acme', name: 'Acme Dev', role: 'Admin' }
  ]
}

function devCapabilities(): MioCloudCapabilities {
  const issuedAt = Date.now()
  return {
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: Object.fromEntries(Object.values(MIO_CAPABILITY_KEYS).map((key) => [key, true])),
    issuedAt,
    flags: {
      share: true,
      team: true,
      'share.create': true,
      'share.manage': true,
      'relay.use': true,
      'team.member': true,
      'enterprise.sso': true
    },
    refreshedAt: issuedAt
  }
}

function devToken(prefix: string): string {
  return `${prefix}-${randomUUID()}`
}

export function createDevMioCloudSession(
  args: {
    localProfileId?: string
    cloudProfileId?: string
    orgId?: string
  } = {}
): MioCloudSessionExchangeResponse {
  const organizations = defaultDevOrganizations()
  const selectedOrg = organizations.find((organization) => organization.orgId === args.orgId)
  const cloudProfileId =
    args.cloudProfileId ??
    (args.localProfileId ? `dev-cloud-${args.localProfileId}` : `dev-cloud-${randomUUID()}`)

  return {
    accessToken: devToken('dev-access'),
    refreshToken: devToken('dev-refresh'),
    expiresAt: Date.now() + DEV_SESSION_TTL_MS,
    cloud: {
      cloudProfileId,
      userId: cleanEnvString(process.env.MIO_CLOUD_DEV_USER_ID, 'dev-user'),
      email: cleanEnvString(process.env.MIO_CLOUD_DEV_EMAIL, 'dev@mio.local'),
      displayName: cleanEnvString(process.env.MIO_CLOUD_DEV_DISPLAY_NAME, 'Mio Dev'),
      activeOrgId: selectedOrg?.orgId,
      activeOrgName: selectedOrg?.name,
      linkedAt: Date.now()
    },
    organizations,
    capabilities: devCapabilities()
  }
}
