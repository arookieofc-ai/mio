import { expect, it } from 'vitest'
import {
  MIO_CAPABILITY_KEYS,
  MIO_PRODUCT_EDITION_CORE,
  MIO_PRODUCT_EDITION_ENTERPRISE
} from '../../shared/mio-profiles/mio-cloud-capabilities'
import { createDefaultLocalMioProfile } from '../../shared/mio-profiles/mio-profiles'
import { initializeActiveTeamProfile } from '../mio-profiles/cloud-auth/active-team-capabilities'
import { assertTeamAllowsBots } from './bot-team-policy'

const FIXED_NOW = 1_700_000_000_000

function installSession(edition: 'core' | 'enterprise', grants: Record<string, boolean>): void {
  const cloud = {
    userId: 'bot-user',
    cloudProfileId: 'bot-cloud',
    email: 'bot@example.test',
    linkedAt: 1
  }
  const profile = { ...createDefaultLocalMioProfile(1), cloud }
  const finish = initializeActiveTeamProfile('/bot-policy', profile)
  finish({
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: FIXED_NOW + 60_000,
    identity: cloud,
    capabilities: { flags: {}, refreshedAt: 1, edition, grants }
  })
}

it('requires the shared bot grant for new capability sessions', () => {
  installSession(MIO_PRODUCT_EDITION_CORE, {})
  expect(() => assertTeamAllowsBots()).toThrow('mio_capability_denied:bots.shared:edition')

  installSession(MIO_PRODUCT_EDITION_ENTERPRISE, {
    [MIO_CAPABILITY_KEYS.sharedBots]: true
  })
  expect(() => assertTeamAllowsBots()).not.toThrow()
})
