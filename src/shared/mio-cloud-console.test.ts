import { expect, it } from 'vitest'
import {
  hasMioCloudConsoleCapability,
  MIO_CLOUD_CONSOLE_CAPABILITY,
  MIO_CLOUD_CONSOLE_LEGACY_FLAG
} from './mio-cloud-console'
import {
  MIO_PRODUCT_EDITION_CORE,
  MIO_PRODUCT_EDITION_ENTERPRISE
} from './mio-profiles/mio-cloud-capabilities'

it('keeps the legacy console flag only for sessions without a capability contract', () => {
  expect(
    hasMioCloudConsoleCapability({
      flags: { [MIO_CLOUD_CONSOLE_LEGACY_FLAG]: true },
      refreshedAt: 1
    })
  ).toBe(true)
  expect(
    hasMioCloudConsoleCapability({
      flags: { [MIO_CLOUD_CONSOLE_LEGACY_FLAG]: true },
      refreshedAt: 1,
      edition: MIO_PRODUCT_EDITION_CORE,
      grants: { [MIO_CLOUD_CONSOLE_CAPABILITY]: true }
    })
  ).toBe(false)
  expect(
    hasMioCloudConsoleCapability({
      flags: {},
      refreshedAt: 1,
      edition: MIO_PRODUCT_EDITION_ENTERPRISE,
      grants: { [MIO_CLOUD_CONSOLE_CAPABILITY]: true }
    })
  ).toBe(true)
  expect(
    hasMioCloudConsoleCapability(
      {
        flags: {},
        refreshedAt: 1,
        edition: MIO_PRODUCT_EDITION_ENTERPRISE,
        grants: { [MIO_CLOUD_CONSOLE_CAPABILITY]: true },
        orgId: 'acme'
      },
      'other'
    )
  ).toBe(false)
})
