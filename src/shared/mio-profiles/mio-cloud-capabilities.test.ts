import { expect, it } from 'vitest'
import {
  MIO_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_CORE,
  MIO_PRODUCT_EDITION_ENTERPRISE,
  getMioCapabilityDocument,
  hasMioCapability,
  isMioCapabilityDocumentExpired,
  normalizeMioCapabilityDocument
} from './mio-cloud-capabilities'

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
