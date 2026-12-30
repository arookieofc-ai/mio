import { cleanCloudServiceOrigin } from '../../../shared/network/cloud-service-url'
import {
  MIO_CLOUD_TEAM_SETTINGS,
  mioCloudTeamPolicySchema
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import {
  hasMioCapabilityContractFields,
  normalizeMioCapabilityDocument
} from '../../../shared/mio-profiles/mio-cloud-capabilities'
import type { MioCloudCapabilities } from '../../../shared/mio-profiles/mio-profiles'

export function normalizeCapabilities(
  value: unknown,
  previous?: MioCloudCapabilities
): MioCloudCapabilities {
  if (previous && value === undefined) {
    return previous
  }
  const record =
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  const rawFlags = record.flags
  const flags: Record<string, boolean> = {}
  let validFlags = false
  if (rawFlags && typeof rawFlags === 'object' && !Array.isArray(rawFlags)) {
    validFlags = true
    for (const [key, flag] of Object.entries(rawFlags)) {
      if (typeof flag === 'boolean') {
        flags[key] = flag
      } else if (key === MIO_CLOUD_TEAM_SETTINGS) {
        validFlags = false
      }
    }
  }
  const consoleOrigin =
    typeof record.consoleOrigin === 'string'
      ? cleanCloudServiceOrigin(record.consoleOrigin, false)
      : null
  const teamPolicy =
    flags[MIO_CLOUD_TEAM_SETTINGS] === true
      ? mioCloudTeamPolicySchema.safeParse(record.teamPolicy)
      : undefined
  const receivedAt = Date.now()
  const timestamp = record.refreshedAt
  const trusted = typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > 0
  const refreshedAt = trusted ? timestamp : receivedAt
  const capabilityDocument = normalizeMioCapabilityDocument(record, refreshedAt)
  return {
    flags,
    receivedAt:
      trusted && previous?.refreshedAtSource === 'server' && previous.refreshedAt === timestamp
        ? previous.receivedAt
        : receivedAt,
    refreshedAt,
    refreshedAtSource:
      trusted && validFlags && teamPolicy?.success !== false ? 'server' : 'fallback',
    ...(hasMioCapabilityContractFields(record) ? capabilityDocument : {}),
    ...(consoleOrigin ? { consoleOrigin } : {}),
    ...(teamPolicy?.success ? { teamPolicy: teamPolicy.data } : {})
  }
}
