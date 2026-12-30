import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { validRange } from 'semver'
import { pluginMarketplaceGitSourceSchema } from '../plugins/catalog/plugin-marketplace'
import { isQualifiedPluginKey } from '../plugins/manifest/plugin-manifest'
import { isValidAppVersion } from '../app-lifecycle/identity/app-version'
import {
  hasMioCapability,
  hasMioCapabilityContract,
  mioCapabilityDocumentMatchesOrg,
  MIO_CAPABILITY_KEYS,
  type MioCloudCapabilities
} from './mio-cloud-capabilities'
import type { MioProfileAuthStatus } from './mio-profiles'

export const MIO_CLOUD_TEAM_SETTINGS = 'team_settings'
export const MIO_CLOUD_DESKTOP_REPORTING = 'desktop.deviceReporting'

export const MIO_CLOUD_TEAM_POLICY_FLAGS = {
  mobileRelay: 'relay.use',
  bots: 'desktop.bots',
  computerUse: 'desktop.computerUse',
  browserUse: 'desktop.browserUse',
  browserCookieImport: 'browser.cookieImport',
  browserPasswordImport: 'browser.passwordImport',
  browserAgentCookieAccess: 'browser.agentCookieAccess',
  browserExtensions: 'browser.extensions',
  cloudVoice: 'voice.cloud',
  keepAwake: 'desktop.keepAwake',
  artifactSharing: 'artifacts.share',
  skillSharing: 'skills.share',
  agentFullAccess: 'agents.fullAccess',
  plugins: 'desktop.plugins',
  officialPlugins: 'plugins.official',
  communityPlugins: 'plugins.community',
  allowMemberSources: 'plugins.memberSources'
} as const

export type MioCloudTeamFeatureFlag =
  (typeof MIO_CLOUD_TEAM_POLICY_FLAGS)[keyof typeof MIO_CLOUD_TEAM_POLICY_FLAGS]

export function getGoverningTeamCapabilities(
  capabilities: MioCloudCapabilities | undefined
): MioCloudCapabilities | undefined {
  if (
    capabilities?.flags[MIO_CLOUD_TEAM_SETTINGS] !== true ||
    !capabilities.teamPolicy?.orgIds?.length
  ) {
    return undefined
  }
  if (
    hasMioCapabilityContract(capabilities) &&
    !hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.organization)
  ) {
    return undefined
  }
  return capabilities
}

export function getDesktopReportingOrgIds(
  capabilities: MioCloudCapabilities | undefined
): string[] {
  if (capabilities?.flags[MIO_CLOUD_DESKTOP_REPORTING] !== true) {
    return []
  }
  if (
    hasMioCapabilityContract(capabilities) &&
    !hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.deviceReporting)
  ) {
    return []
  }
  const policy = getGoverningTeamCapabilities(capabilities)?.teamPolicy
  return policy?.reportingOrgIds?.filter((id) => policy.orgIds.includes(id)) ?? []
}

export function hasMioCloudPluginPolicy(capabilities: MioCloudCapabilities | undefined): boolean {
  return (
    !hasMioCapabilityContract(capabilities) ||
    hasMioCapability(capabilities, MIO_CAPABILITY_KEYS.pluginPolicy)
  )
}

export function isMioCloudTeamFeatureBlocked(
  auth: MioProfileAuthStatus | null,
  flag: MioCloudTeamFeatureFlag
): boolean {
  return getMioCloudTeamCapabilities(auth)?.flags[flag] === false
}

export function getMioCloudTeamCapabilities(
  auth: MioProfileAuthStatus | null
): MioCloudCapabilities | undefined {
  if (auth?.state !== 'connected' || !auth.cloud) {
    return undefined
  }
  return mioCapabilityDocumentMatchesOrg(auth.capabilities, auth.cloud.activeOrgId)
    ? getGoverningTeamCapabilities(auth.capabilities)
    : undefined
}

export function managesUpdates(
  policy:
    | Pick<
        MioCloudTeamPolicy,
        'updateChannel' | 'updateDelayDays' | 'minimumVersion' | 'forceUpdates'
      >
    | undefined
): boolean {
  return (
    policy?.updateChannel !== undefined ||
    policy?.updateDelayDays !== undefined ||
    policy?.minimumVersion !== undefined ||
    policy?.forceUpdates === true
  )
}

const requiredPluginRuleSchema = lazyZodSchema(() =>
  z.object({
    pluginKey: z.string().refine(isQualifiedPluginKey),
    catalog: z.union([z.enum(['official', 'community']), pluginMarketplaceGitSourceSchema]),
    version: z
      .string()
      .max(128)
      .refine((range) => range.trim().length > 0 && validRange(range) !== null)
  })
)
export type RequiredPluginRule = z.infer<typeof requiredPluginRuleSchema>

export const agentCliPolicyModeSchema = lazyZodSchema(() =>
  z.enum(['member', 'off', 'remind', 'auto', 'unknown']).catch('unknown')
)

export const mioCloudTeamPolicySchema = lazyZodSchema(() =>
  z.object({
    orgIds: z.array(z.string().min(1)).min(1),
    reportingOrgIds: z.array(z.string().min(1)).optional(),
    internalCatalogs: z.array(pluginMarketplaceGitSourceSchema).optional(),
    internalCatalogAttribution: z
      .array(
        z.object({ catalog: pluginMarketplaceGitSourceSchema, teamNames: z.array(z.string()) })
      )
      .optional(),
    requiredPlugins: z.array(z.string().refine(isQualifiedPluginKey)).optional(),
    requiredPluginRules: z.array(requiredPluginRuleSchema).optional(),
    blockedPlugins: z.array(z.string().refine(isQualifiedPluginKey)).optional(),
    agentCliUpdateMode: agentCliPolicyModeSchema.optional(),
    updateChannel: z.enum(['stable', 'rc']).optional(),
    updateDelayDays: z.number().int().min(0).max(90).optional(),
    minimumVersion: z.string().max(64).refine(isValidAppVersion).optional(),
    forceUpdates: z.boolean().optional(),
    forceUpdateDelayDays: z.number().int().min(0).max(30).optional(),
    forceUsesMemberDelay: z.boolean().optional(),
    restartDeadlineHours: z.number().int().min(1).max(168).optional()
  })
)

export type MioCloudTeamPolicy = z.infer<typeof mioCloudTeamPolicySchema>

export function parseMioCloudTeamPolicy(value: unknown): MioCloudTeamPolicy | undefined {
  const parsed = mioCloudTeamPolicySchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}
