import { expect, it } from 'vitest'
import { toServerStatus } from './mio-account-server-status'
import {
  MIO_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_ENTERPRISE,
  summarizeMioCapabilities
} from '../../shared/mio-profiles/mio-cloud-capabilities'
import type { MioProfileAuthStatus } from '../../shared/mio-profiles/mio-profiles'

const storage = { kind: 'os-keychain' } as const

it('reports a legacy session without inventing capability grants', () => {
  const auth: MioProfileAuthStatus = {
    activeProfileId: 'local-default',
    configured: true,
    state: 'connected',
    persistence: 'encrypted',
    capabilities: { flags: { 'relay.use': true }, refreshedAt: 100 }
  }

  expect(toServerStatus(auth, storage)).toMatchObject({
    lastConfirmedAt: 100,
    capabilitySummary: {
      contract: 'legacy',
      edition: 'core',
      granted: [],
      expired: false,
      orgMatches: true
    }
  })
})

it('reports only active contract grants and preserves enterprise metadata', () => {
  const summary = summarizeMioCapabilities(
    {
      flags: {},
      refreshedAt: 100,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: {
        [MIO_CAPABILITY_KEYS.audit]: true,
        [MIO_CAPABILITY_KEYS.organization]: false,
        'unknown.capability': true
      },
      issuedAt: 90,
      expiresAt: 200,
      orgId: 'acme',
      policyVersion: 'policy-7'
    },
    100,
    'acme'
  )

  expect(summary).toEqual({
    contract: 'v1',
    edition: 'enterprise',
    granted: [MIO_CAPABILITY_KEYS.audit, 'unknown.capability'],
    expired: false,
    orgMatches: true,
    issuedAt: 90,
    expiresAt: 200,
    orgId: 'acme',
    policyVersion: 'policy-7'
  })
})

it('marks a contract expired while keeping the issued grant list inspectable', () => {
  const summary = summarizeMioCapabilities(
    {
      flags: {},
      refreshedAt: 100,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: { [MIO_CAPABILITY_KEYS.audit]: true },
      issuedAt: 100,
      expiresAt: 200
    },
    200
  )

  expect(summary.expired).toBe(true)
  expect(summary.orgMatches).toBe(true)
  expect(summary.granted).toEqual([MIO_CAPABILITY_KEYS.audit])
})

it('marks a stale organization-bound document as unusable', () => {
  const summary = summarizeMioCapabilities(
    {
      flags: {},
      refreshedAt: 100,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: { [MIO_CAPABILITY_KEYS.organization]: true },
      issuedAt: 100,
      orgId: 'acme'
    },
    100,
    'other'
  )

  expect(summary.orgMatches).toBe(false)
})

it('binds the server status summary to the active organization', () => {
  const auth: MioProfileAuthStatus = {
    activeProfileId: 'local-default',
    configured: true,
    state: 'connected',
    persistence: 'encrypted',
    cloud: {
      cloudProfileId: 'cloud-profile',
      userId: 'user',
      email: 'user@example.com',
      activeOrgId: 'other',
      linkedAt: 1
    },
    capabilities: {
      flags: {},
      refreshedAt: 100,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: { [MIO_CAPABILITY_KEYS.audit]: true },
      issuedAt: 100,
      orgId: 'acme'
    }
  }

  expect(toServerStatus(auth, storage).capabilitySummary?.orgMatches).toBe(false)
})
