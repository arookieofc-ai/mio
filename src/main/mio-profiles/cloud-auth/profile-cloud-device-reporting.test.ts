import { afterEach, expect, it, vi } from 'vitest'
import type { MioCloudCapabilities } from '../../../shared/mio-profiles/mio-cloud-capabilities'
import {
  hasMioCapabilityContract,
  MIO_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_ENTERPRISE
} from '../../../shared/mio-profiles/mio-cloud-capabilities'
import type { MioCloudSession } from '../cloud-session/profile-cloud-session-store'
import { getMioCloudAuthConfig } from './profile-cloud-auth-config'
import {
  refreshMioCloudCapabilities,
  refreshMioCloudSession,
  uploadDesktopReportAfterCapabilityRefresh
} from './profile-cloud-client'

vi.mock('../../../shared/app-lifecycle/app-environment', () => ({
  hasAppEnvironment: () => true,
  getAppEnvironment: () => ({ getVersion: () => '4.2.0' })
}))
afterEach(() => vi.unstubAllGlobals())

it('keeps device data off authorization requests and only uploads after fresh opt-in', async () => {
  const configState = getMioCloudAuthConfig(
    { MIO_CLOUD_API_URL: 'https://auth.example.test', MIO_CLOUD_CLIENT_ID: 'mio-desktop' },
    false
  )
  if (!configState.configured) {
    throw new Error('Missing fixture config')
  }
  const { config } = configState
  const optedIn: MioCloudCapabilities = {
    flags: { team_settings: true, 'desktop.deviceReporting': true },
    refreshedAt: 1,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: {
      [MIO_CAPABILITY_KEYS.organization]: true,
      [MIO_CAPABILITY_KEYS.deviceReporting]: true
    },
    teamPolicy: { orgIds: ['org_team'], reportingOrgIds: ['org_team'] }
  }
  const session: MioCloudSession = {
    accessToken: 'fixture-access',
    refreshToken: 'fixture-refresh',
    expiresAt: 10_000,
    capabilities: optedIn
  }
  const cloud = { cloudProfileId: 'desktop', userId: 'member', email: 'member@example.test' }
  const sent: Headers[] = []
  let capabilities: MioCloudCapabilities = optedIn
  vi.stubGlobal('fetch', async (_url: string, request: RequestInit) => {
    sent.push(new Headers(request.headers))
    return Response.json({ ...session, cloud, capabilities })
  })

  await refreshMioCloudSession(config, session)
  for (const teamPolicy of [
    undefined,
    { orgIds: ['org_team'] },
    { orgIds: ['org_team'], reportingOrgIds: [] }
  ]) {
    capabilities = teamPolicy ? { ...optedIn, teamPolicy } : { flags: {}, refreshedAt: 2 }
    const fresh = await refreshMioCloudCapabilities(config, session)
    if (!teamPolicy) {
      expect(hasMioCapabilityContract(fresh.capabilities)).toBe(false)
    }
    await uploadDesktopReportAfterCapabilityRefresh(config, session, fresh.capabilities)
  }
  capabilities = { ...optedIn, flags: { team_settings: true } }
  const legacy = await refreshMioCloudCapabilities(config, session)
  await uploadDesktopReportAfterCapabilityRefresh(config, session, legacy.capabilities)
  expect(sent).toHaveLength(5)
  for (const headers of sent) {
    expect(headers.has('x-mio-client')).toBe(false)
    expect(headers.has('x-mio-app-version')).toBe(false)
    expect(headers.has('x-mio-required-plugin-failures')).toBe(false)
  }

  capabilities = optedIn
  const fresh = await refreshMioCloudCapabilities(config, session)
  await uploadDesktopReportAfterCapabilityRefresh(config, session, fresh.capabilities)
  expect(sent).toHaveLength(7)
  const [authorizationCheck, report] = sent.slice(5)
  expect(authorizationCheck?.has('x-mio-client')).toBe(false)
  expect(report?.get('x-mio-client')).toMatch(/^v=4\.2\.0; os=/)
  expect(report?.has('x-mio-required-plugin-failures')).toBe(false)
  expect(report?.get('authorization')).toBe('Bearer fixture-access')
})
