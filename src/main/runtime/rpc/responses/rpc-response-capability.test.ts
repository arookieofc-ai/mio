import { expect, it } from 'vitest'
import { MioCapabilityDeniedError } from '../../../../shared/mio-profiles/mio-capability-admission'
import { MIO_CAPABILITY_KEYS } from '../../../../shared/mio-profiles/mio-cloud-capabilities'
import { mapRuntimeError } from './rpc-response'

it('preserves capability admission errors across the RPC envelope', () => {
  const response = mapRuntimeError(
    'request-1',
    { runtimeId: 'runtime-1' },
    new MioCapabilityDeniedError(MIO_CAPABILITY_KEYS.organization, 'edition')
  )

  expect(response).toMatchObject({
    id: 'request-1',
    ok: false,
    error: {
      code: 'mio_capability_denied',
      message: 'mio_capability_denied:org.management:edition',
      data: {
        capability: 'org.management',
        reason: 'edition'
      }
    }
  })
})
