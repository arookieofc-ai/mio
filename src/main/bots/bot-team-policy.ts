import { BotsDisabledError, isBotsEnabled } from '../../shared/bots-switch'
import {
  hasMioCapabilityContract,
  MIO_CAPABILITY_KEYS
} from '../../shared/mio-profiles/mio-cloud-capabilities'
import { MIO_CLOUD_TEAM_POLICY_FLAGS } from '../../shared/mio-profiles/mio-cloud-team-policy'
import {
  getActiveMioCloudCapabilities,
  isTeamFeatureBlocked
} from '../mio-profiles/cloud-auth/active-team-capabilities'
import { assertMioCapability } from '../../shared/mio-profiles/mio-capability-admission'

export const BOTS_BLOCKED_BY_TEAM = 'Bots are turned off by your team.'

export function botsBlockedByTeam(): boolean {
  return isTeamFeatureBlocked(MIO_CLOUD_TEAM_POLICY_FLAGS.bots)
}

export function areHostBotsEnabled(settings: Parameters<typeof isBotsEnabled>[0]): boolean {
  return isBotsEnabled(settings) && !botsBlockedByTeam()
}

export function assertTeamAllowsBots(): void {
  const capabilities = getActiveMioCloudCapabilities()
  if (hasMioCapabilityContract(capabilities)) {
    assertMioCapability(capabilities, MIO_CAPABILITY_KEYS.sharedBots)
  }
  if (botsBlockedByTeam()) {
    throw new BotsDisabledError(BOTS_BLOCKED_BY_TEAM)
  }
}

export function assertHostBotsEnabled(settings: Parameters<typeof isBotsEnabled>[0]): void {
  assertTeamAllowsBots()
  if (!isBotsEnabled(settings)) {
    throw new BotsDisabledError()
  }
}
