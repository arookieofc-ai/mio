import { cleanCloudServiceOrigin } from '../../../shared/network/cloud-service-url'
import { collectAuthorizedDesktopReport } from './desktop-client-report'
import type {
  MioCloudCapabilities,
  MioCloudOrgSummary,
  MioProfileCloudSummary
} from '../../../shared/mio-profiles/mio-profiles'
import {
  hasMioCapabilityContractFields,
  normalizeMioCapabilityDocument
} from '../../../shared/mio-profiles/mio-cloud-capabilities'
import {
  MIO_CLOUD_TEAM_SETTINGS,
  parseMioCloudTeamPolicy
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import type { MioCloudAuthConfig } from './profile-cloud-auth-config'
import type { MioCloudSession } from '../cloud-session/profile-cloud-session-store'
import type { MioCloudSessionExchangeResponse } from '../cloud-session/profile-cloud-session-exchange'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'

type ExchangeCodeArgs = {
  code: string
  codeVerifier: string
  nonce: string
  redirectUri: string
  state: string
  localProfileId: string
}

type CreateCloudProfileArgs = {
  orgId?: string
  name?: string
}

type SelectOrgResponse = {
  cloud: MioProfileCloudSummary
  organizations?: MioCloudOrgSummary[]
  capabilities: MioCloudCapabilities
}

type CapabilityRefreshResponse = {
  cloud?: MioProfileCloudSummary
  organizations?: MioCloudOrgSummary[]
  capabilities: MioCloudCapabilities
}

export class MioCloudRequestError extends Error {
  // Preserve the server error discriminator so callers can distinguish business 4xx outcomes.
  constructor(
    public readonly statusCode: number,
    public readonly errorCode?: string
  ) {
    super(`mio_cloud_request_failed_${statusCode}`)
    this.name = 'MioCloudRequestError'
  }
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new Error(`invalid_mio_cloud_${field}`)
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error(`invalid_mio_cloud_${field}`)
  }
  return trimmed
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}

function assertNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`invalid_mio_cloud_${field}`)
  }
  return value
}

function normalizeCapabilities(value: unknown): MioCloudCapabilities {
  const fallbackRefreshedAt = Date.now()
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  const refreshedAt =
    typeof record.refreshedAt === 'number' && Number.isFinite(record.refreshedAt)
      ? record.refreshedAt
      : fallbackRefreshedAt
  const capabilityDocument = normalizeMioCapabilityDocument(record, refreshedAt)
  const flags: Record<string, boolean> = {}
  if (record.flags && typeof record.flags === 'object' && !Array.isArray(record.flags)) {
    for (const [key, flag] of Object.entries(record.flags)) {
      if (typeof flag === 'boolean') {
        flags[key] = flag
      }
    }
  }
  const consoleOrigin =
    typeof record.consoleOrigin === 'string'
      ? cleanCloudServiceOrigin(record.consoleOrigin, false)
      : null
  const teamPolicy =
    flags[MIO_CLOUD_TEAM_SETTINGS] === true ? parseMioCloudTeamPolicy(record.teamPolicy) : undefined
  return {
    flags,
    refreshedAt,
    ...(hasMioCapabilityContractFields(record) ? capabilityDocument : {}),
    ...(consoleOrigin ? { consoleOrigin } : {}),
    ...(teamPolicy ? { teamPolicy } : {})
  }
}

function normalizeOrganizations(value: unknown): MioCloudOrgSummary[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const organizations: MioCloudOrgSummary[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as Record<string, unknown>
    if (typeof record.orgId !== 'string' || typeof record.name !== 'string') {
      continue
    }
    const orgId = record.orgId.trim()
    const name = record.name.trim()
    if (!orgId || !name) {
      continue
    }
    organizations.push({
      orgId,
      name,
      role: typeof record.role === 'string' && record.role.trim() ? record.role.trim() : undefined
    })
  }
  return organizations
}

function normalizeCloudSummary(value: unknown): MioProfileCloudSummary {
  if (!value || typeof value !== 'object') {
    throw new Error('invalid_mio_cloud_profile')
  }
  const record = value as Record<string, unknown>
  return {
    cloudProfileId: assertString(record.cloudProfileId, 'profile_id'),
    userId: assertString(record.userId, 'user_id'),
    email: assertString(record.email, 'email'),
    displayName: optionalString(record.displayName),
    activeOrgId: optionalString(record.activeOrgId),
    activeOrgName: optionalString(record.activeOrgName),
    linkedAt:
      typeof record.linkedAt === 'number' && Number.isFinite(record.linkedAt)
        ? record.linkedAt
        : Date.now()
  }
}

function normalizeSessionResponse(value: unknown): MioCloudSessionExchangeResponse {
  if (!value || typeof value !== 'object') {
    throw new Error('invalid_mio_cloud_session')
  }
  const record = value as Record<string, unknown>
  return {
    accessToken: assertString(record.accessToken, 'access_token'),
    refreshToken: assertString(record.refreshToken, 'refresh_token'),
    expiresAt: assertNumber(record.expiresAt, 'expires_at'),
    cloud: normalizeCloudSummary(record.cloud),
    organizations: normalizeOrganizations(record.organizations),
    capabilities: normalizeCapabilities(record.capabilities)
  }
}

const CLOUD_REQUEST_TIMEOUT_MS = 30_000

// Two attempts plus the replay delay must settle inside the server's 60s rotation grace.
const CLOUD_REFRESH_TIMEOUT_MS = 20_000

type PostJsonOptions = {
  accessToken?: string
  timeoutMs?: number
  reportHeaders?: Record<string, string>
}

// Without an explicit rejection, a rotating credential may already be spent.
export function isAmbiguousCloudRequestFailure(error: unknown): boolean {
  return !(error instanceof MioCloudRequestError)
}

// Proxies, CDNs and gateways answer with HTML; only the auth server's JSON carries a verdict.
async function readCloudErrorCode(response: Response): Promise<string | undefined> {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    await cancelUnreadResponseBody(response)
    return undefined
  }
  try {
    const body: unknown = await response.json()
    return body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : undefined
  } catch {
    return undefined
  }
}

async function postJson<T>(url: string, body: unknown, options?: PostJsonOptions): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options?.accessToken ? { authorization: `Bearer ${options.accessToken}` } : {}),
      ...options?.reportHeaders
    },
    body: JSON.stringify(body),
    // Redirects could leak rotating credentials; timeout bounds renderer IPC waits.
    redirect: 'error',
    signal: AbortSignal.timeout(options?.timeoutMs ?? CLOUD_REQUEST_TIMEOUT_MS)
  })
  if (!response.ok) {
    throw new MioCloudRequestError(response.status, await readCloudErrorCode(response))
  }
  return (await response.json()) as T
}

export async function exchangeMioCloudAuthCode(
  config: MioCloudAuthConfig,
  args: ExchangeCodeArgs
): Promise<MioCloudSessionExchangeResponse> {
  return normalizeSessionResponse(
    await postJson(config.sessionEndpoint, {
      code: args.code,
      codeVerifier: args.codeVerifier,
      nonce: args.nonce,
      redirectUri: args.redirectUri,
      state: args.state,
      localProfileId: args.localProfileId
    })
  )
}

export async function refreshMioCloudCapabilities(
  config: MioCloudAuthConfig,
  session: MioCloudSession
): Promise<CapabilityRefreshResponse> {
  const response = await postJson<{
    cloud?: unknown
    organizations?: unknown
    capabilities: unknown
  }>(config.capabilitiesEndpoint, {}, { accessToken: session.accessToken })
  return {
    cloud: response.cloud === undefined ? undefined : normalizeCloudSummary(response.cloud),
    organizations: normalizeOrganizations(response.organizations),
    capabilities: normalizeCapabilities(response.capabilities)
  }
}

export async function uploadDesktopReportAfterCapabilityRefresh(
  config: MioCloudAuthConfig,
  session: MioCloudSession,
  capabilities: MioCloudCapabilities
): Promise<void> {
  const reportHeaders = collectAuthorizedDesktopReport(capabilities, session.identity)
  if (reportHeaders) {
    await postJson(
      config.capabilitiesEndpoint,
      {},
      { accessToken: session.accessToken, reportHeaders }
    )
  }
}

export async function refreshMioCloudSession(
  config: MioCloudAuthConfig,
  session: MioCloudSession
): Promise<MioCloudSessionExchangeResponse> {
  return normalizeSessionResponse(
    await postJson(
      config.refreshEndpoint,
      { refreshToken: session.refreshToken },
      { timeoutMs: CLOUD_REFRESH_TIMEOUT_MS }
    )
  )
}

export async function createMioCloudProfile(
  config: MioCloudAuthConfig,
  session: MioCloudSession,
  args: CreateCloudProfileArgs
): Promise<MioCloudSessionExchangeResponse> {
  return normalizeSessionResponse(
    await postJson(
      config.profileEndpoint,
      // The refresh token proves the long-lived sign-in, not just a short-lived access token.
      { orgId: args.orgId, name: args.name, refreshToken: session.refreshToken },
      { accessToken: session.accessToken }
    )
  )
}

export async function selectMioCloudOrg(
  config: MioCloudAuthConfig,
  session: MioCloudSession,
  orgId: string
): Promise<SelectOrgResponse> {
  const response = await postJson<{
    cloud: unknown
    organizations?: unknown
    capabilities: unknown
  }>(config.orgEndpoint, { orgId }, { accessToken: session.accessToken })
  return {
    cloud: normalizeCloudSummary(response.cloud),
    organizations: normalizeOrganizations(response.organizations),
    capabilities: normalizeCapabilities(response.capabilities)
  }
}

export async function revokeMioCloudSession(
  config: MioCloudAuthConfig,
  session: MioCloudSession
): Promise<void> {
  await postJson(
    config.logoutEndpoint,
    { refreshToken: session.refreshToken },
    { accessToken: session.accessToken }
  )
}
