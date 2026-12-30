import { expect, it } from 'vitest'
import { hasMioCloudConsoleCapability } from '../mio-cloud-console'
import {
  MIO_CAPABILITY_KEYS,
  MIO_ENTERPRISE_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_CORE,
  MIO_PRODUCT_EDITION_ENTERPRISE,
  getMioCapabilityDocument,
  hasMioCapabilityContract,
  hasMioCapability,
  isMioCapabilityDocumentExpired,
  mioCapabilityContractChanged,
  mioCapabilityDocumentMatchesOrg,
  normalizeMioCapabilityDocument,
  retainMioCapabilityContract
} from './mio-cloud-capabilities'
import {
  MIO_CAPABILITY_DENIED_CODE,
  MioCapabilityDeniedError,
  assertMioCapability,
  assertMioCapabilityForOrg,
  mioCapabilityDenialReason
} from './mio-capability-admission'
import {
  getDesktopReportingOrgIds,
  getGoverningTeamCapabilities,
  MIO_CLOUD_DESKTOP_REPORTING,
  MIO_CLOUD_TEAM_SETTINGS
} from './mio-cloud-team-policy'

it('normalizes a legacy response to Core without granting enterprise capabilities', () => {
  const document = normalizeMioCapabilityDocument({ flags: { 'relay.use': true } }, 100)

  expect(document).toEqual({ edition: MIO_PRODUCT_EDITION_CORE, grants: {}, issuedAt: 100 })
  expect(
    hasMioCapability(
      { flags: { 'relay.use': true }, refreshedAt: 100 },
      MIO_CAPABILITY_KEYS.organization
    )
  ).toBe(false)
})

it('keeps only valid grants and enterprise metadata', () => {
  const document = normalizeMioCapabilityDocument(
    {
      edition: 'enterprise',
      grants: {
        [MIO_CAPABILITY_KEYS.organization]: true,
        [MIO_CAPABILITY_KEYS.audit]: false,
        invalid: 'true',
        empty: null
      },
      issuedAt: 200,
      expiresAt: 300,
      orgId: ' acme ',
      policyVersion: ' policy-1 '
    },
    100
  )

  expect(document).toEqual({
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: {
      [MIO_CAPABILITY_KEYS.organization]: true,
      [MIO_CAPABILITY_KEYS.audit]: false
    },
    issuedAt: 200,
    expiresAt: 300,
    orgId: 'acme',
    policyVersion: 'policy-1'
  })
})

it('uses refreshedAt when a capability document omits issuedAt', () => {
  const document = getMioCapabilityDocument({
    flags: {},
    refreshedAt: 400,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.audit]: true }
  })

  expect(document.issuedAt).toBe(400)
  expect(
    hasMioCapability({ ...document, flags: {}, refreshedAt: 400 }, MIO_CAPABILITY_KEYS.audit)
  ).toBe(true)
})

it('does not grant capabilities after the document expires', () => {
  const document = normalizeMioCapabilityDocument(
    {
      edition: 'enterprise',
      grants: { [MIO_CAPABILITY_KEYS.audit]: true },
      issuedAt: 100,
      expiresAt: 200
    },
    100
  )

  expect(isMioCapabilityDocumentExpired(document, 200)).toBe(true)
  expect(
    hasMioCapability({ ...document, flags: {}, refreshedAt: 100 }, MIO_CAPABILITY_KEYS.audit)
  ).toBe(false)
})

it('uses the admission clock consistently before a capability document expires', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.audit]: true },
    issuedAt: 100,
    expiresAt: 200
  }

  expect(mioCapabilityDenialReason(capabilities, MIO_CAPABILITY_KEYS.audit, 150)).toBeUndefined()
  expect(mioCapabilityDenialReason(capabilities, MIO_CAPABILITY_KEYS.audit, 200)).toBe('expired')
})

it('does not let a Core document grant an Enterprise capability', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_CORE,
    grants: { [MIO_CAPABILITY_KEYS.organization]: true }
  }

  expect(hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.organization)).toBe(false)
  expect(mioCapabilityDenialReason(capabilities, MIO_CAPABILITY_KEYS.organization, 100)).toBe(
    'edition'
  )
})

it('rejects every Enterprise grant from a Core document', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_CORE,
    grants: Object.fromEntries(MIO_ENTERPRISE_CAPABILITY_KEYS.map((key) => [key, true]))
  }

  for (const key of MIO_ENTERPRISE_CAPABILITY_KEYS) {
    expect(hasMioCapability(capabilities, key)).toBe(false)
    expect(mioCapabilityDenialReason(capabilities, key, 100)).toBe('edition')
  }
})

it('keeps the Core capability keys grantable under a Core document', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_CORE,
    grants: {
      [MIO_CAPABILITY_KEYS.remoteRuntime]: true,
      [MIO_CAPABILITY_KEYS.mobileRelay]: true,
      [MIO_CAPABILITY_KEYS.personalBots]: true
    }
  }

  expect(hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.remoteRuntime)).toBe(true)
  expect(hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.mobileRelay)).toBe(true)
  expect(hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.personalBots)).toBe(true)
})

it('keeps cloud console admission aligned with the capability contract and organization', () => {
  expect(hasMioCloudConsoleCapability({ flags: { billing: true }, refreshedAt: 100 }, 'acme')).toBe(
    true
  )
  expect(
    hasMioCloudConsoleCapability(
      {
        flags: { billing: true },
        refreshedAt: 100,
        edition: MIO_PRODUCT_EDITION_CORE,
        grants: { [MIO_CAPABILITY_KEYS.organization]: true }
      },
      'acme'
    )
  ).toBe(false)
  expect(
    hasMioCloudConsoleCapability(
      {
        flags: {},
        refreshedAt: 100,
        edition: MIO_PRODUCT_EDITION_ENTERPRISE,
        grants: { [MIO_CAPABILITY_KEYS.organization]: true },
        orgId: 'acme'
      },
      'other'
    )
  ).toBe(false)
})

it('intersects the capability contract with team policy while keeping legacy policy readable', () => {
  const policy = { orgIds: ['acme'] }
  const legacy = {
    flags: { [MIO_CLOUD_TEAM_SETTINGS]: true },
    teamPolicy: policy,
    refreshedAt: 100
  }
  const core = {
    ...legacy,
    edition: MIO_PRODUCT_EDITION_CORE,
    grants: {}
  }
  const enterprise = {
    ...legacy,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.organization]: true }
  }

  expect(hasMioCapabilityContract(legacy)).toBe(false)
  expect(getGoverningTeamCapabilities(legacy)).toBe(legacy)
  expect(getGoverningTeamCapabilities(core)).toBeUndefined()
  expect(getGoverningTeamCapabilities(enterprise)).toBe(enterprise)
})

it('does not apply an organization-bound document to another active organization', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.organization]: true },
    orgId: 'acme'
  }

  expect(mioCapabilityDocumentMatchesOrg(capabilities, 'acme')).toBe(true)
  expect(mioCapabilityDocumentMatchesOrg(capabilities, 'other')).toBe(false)
  expect(mioCapabilityDocumentMatchesOrg(capabilities, undefined)).toBe(false)
})

it('reports an organization mismatch through the admission contract', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.organization]: true },
    orgId: 'acme',
    issuedAt: 100
  }

  expect(() =>
    assertMioCapabilityForOrg(capabilities, MIO_CAPABILITY_KEYS.organization, 'other', 100)
  ).toThrow('mio_capability_denied:org.management:org')
})

it('requires the device reporting grant for new capability sessions', () => {
  const policy = { orgIds: ['acme'], reportingOrgIds: ['acme'] }
  const base = {
    flags: { [MIO_CLOUD_TEAM_SETTINGS]: true, [MIO_CLOUD_DESKTOP_REPORTING]: true },
    teamPolicy: policy,
    refreshedAt: 100
  }

  expect(
    getDesktopReportingOrgIds({
      ...base,
      edition: MIO_PRODUCT_EDITION_CORE,
      grants: {}
    })
  ).toEqual([])
  expect(
    getDesktopReportingOrgIds({
      ...base,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: {
        [MIO_CAPABILITY_KEYS.organization]: true,
        [MIO_CAPABILITY_KEYS.deviceReporting]: true
      }
    })
  ).toEqual(['acme'])
})

it('throws a stable admission error for a missing grant', () => {
  const capabilities = {
    flags: {},
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: {}
  }

  expect(() => assertMioCapability(capabilities, MIO_CAPABILITY_KEYS.audit, 100)).toThrow(
    `${MIO_CAPABILITY_DENIED_CODE}:${MIO_CAPABILITY_KEYS.audit}:missing`
  )

  try {
    assertMioCapability(capabilities, MIO_CAPABILITY_KEYS.audit, 100)
  } catch (error) {
    expect(error).toBeInstanceOf(MioCapabilityDeniedError)
    expect(error).toMatchObject({
      code: MIO_CAPABILITY_DENIED_CODE,
      capability: MIO_CAPABILITY_KEYS.audit,
      reason: 'missing'
    })
  }
})

it('detects contract changes without treating grant order or refresh time as policy changes', () => {
  const previous = {
    flags: { legacy: true },
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: {
      [MIO_CAPABILITY_KEYS.audit]: true,
      [MIO_CAPABILITY_KEYS.organization]: false
    },
    issuedAt: 90,
    expiresAt: 200,
    orgId: 'acme',
    policyVersion: 'policy-1'
  }
  const samePolicy = {
    ...previous,
    refreshedAt: 200,
    grants: {
      [MIO_CAPABILITY_KEYS.organization]: false,
      [MIO_CAPABILITY_KEYS.audit]: true
    }
  }

  expect(mioCapabilityContractChanged(previous, samePolicy)).toBe(false)
  expect(
    mioCapabilityContractChanged(previous, {
      ...samePolicy,
      grants: { [MIO_CAPABILITY_KEYS.audit]: false }
    })
  ).toBe(true)
  expect(mioCapabilityContractChanged(previous, { ...samePolicy, flags: { legacy: false } })).toBe(
    false
  )
})

it('retains a newer contract when a legacy payload arrives during rollout', () => {
  const previous = {
    flags: { team_settings: true },
    refreshedAt: 100,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.audit]: true },
    issuedAt: 90,
    orgId: 'acme'
  }
  const incoming = { flags: { team_settings: false }, refreshedAt: 200 }

  expect(retainMioCapabilityContract(previous, incoming)).toEqual({
    ...incoming,
    edition: MIO_PRODUCT_EDITION_ENTERPRISE,
    grants: { [MIO_CAPABILITY_KEYS.audit]: true },
    issuedAt: 90,
    orgId: 'acme'
  })
})
