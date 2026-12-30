import { afterEach, describe, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  allowsPlaintextMioCloudSession,
  getMioCloudAuthConfig,
  getMioPushGatewayUrl,
  isMioCloudDevAuthEnabled
} from './profile-cloud-auth-config'

const DEV_OVERRIDES = {
  MIO_CLOUD_API_URL: 'http://127.0.0.1:8787',
  MIO_CLOUD_CLIENT_ID: 'local-client',
  MIO_CLOUD_DEV_AUTH: '1',
  MIO_CLOUD_ALLOW_PLAINTEXT_SESSION: '1'
}

describe('Mio cloud auth config read from the installed app environment', () => {
  afterEach(() => installFakeAppEnvironment())

  it('keeps private desktop credentials and the relay on a single HTTPS origin', () => {
    const env = {
      ...DEV_OVERRIDES,
      MIO_SELF_HOSTED_URL: 'https://relay.example.org/',
      MIO_CLOUD_SESSION_URL: 'https://other.example.org/session',
      MIO_RELAY_URL: 'https://other.example.org'
    }
    expect(isMioCloudDevAuthEnabled(env, false)).toBe(false)
    expect(getMioCloudAuthConfig(env, false)).toMatchObject({
      configured: true,
      config: {
        sessionEndpoint: 'https://relay.example.org/v1/desktop/auth/session',
        relayDirectorUrl: 'https://relay.example.org'
      }
    })
    expect(getMioCloudAuthConfig({ MIO_SELF_HOSTED_URL: 'http://127.0.0.1' }, false)).toMatchObject(
      { configured: false }
    )
  })

  it('refuses dev auth, plaintext sessions and HTTP endpoints in a packaged host', () => {
    installFakeAppEnvironment({ isPackaged: () => true })

    expect(isMioCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(false)
    expect(allowsPlaintextMioCloudSession(DEV_OVERRIDES)).toBe(false)
    expect(getMioCloudAuthConfig(DEV_OVERRIDES)).toEqual({
      configured: false,
      setupMessage: 'Mio Cloud sign-in is not configured for this build.'
    })
    expect(getMioPushGatewayUrl({ MIO_PUSH_GATEWAY_URL: 'http://127.0.0.1:9000' })).toBe(
      'https://push.onorca.dev'
    )
    expect(getMioCloudAuthConfig({})).toMatchObject({
      configured: true,
      config: { apiBaseUrl: 'https://login.onorca.dev', clientId: 'mio-desktop' }
    })
  })

  it('allows the dev overrides in an unpackaged host', () => {
    installFakeAppEnvironment({ isPackaged: () => false })

    expect(isMioCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(true)
    expect(allowsPlaintextMioCloudSession(DEV_OVERRIDES)).toBe(true)
    expect(getMioCloudAuthConfig(DEV_OVERRIDES)).toMatchObject({
      configured: true,
      config: { apiBaseUrl: 'http://127.0.0.1:8787', clientId: 'local-client' }
    })
    expect(getMioCloudAuthConfig({})).toMatchObject({ configured: false })
  })

  it('reads as unpackaged when no app environment is installed, as a bare Node import did', () => {
    // Test setup installs a fake environment, and there is no uninstall API.
    Reflect.deleteProperty(globalThis, Symbol.for('mio.host.appEnvironment'))
    expect(hasAppEnvironment()).toBe(false)

    expect(isMioCloudDevAuthEnabled(DEV_OVERRIDES)).toBe(true)
    expect(getMioCloudAuthConfig({})).toMatchObject({ configured: false })
  })
})
