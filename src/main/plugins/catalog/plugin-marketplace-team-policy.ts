import type { MioCloudCapabilities } from '../../../shared/mio-profiles/mio-cloud-capabilities'
import {
  MIO_CLOUD_TEAM_POLICY_FLAGS as flags,
  hasMioCloudPluginPolicy,
  type RequiredPluginRule
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import {
  isOfficialMarketplaceGitSource,
  isSameGitRepository,
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  type PluginMarketplaceGitSource
} from '../../../shared/plugins/catalog/plugin-marketplace'
import { COMMUNITY_MARKETPLACE_GIT_SOURCE } from '../../../shared/plugins/catalog/plugin-install-link'
import {
  marketplaceSourceId,
  type PluginMarketplaceRegisteredSource,
  type PluginMarketplaceStore
} from './plugin-marketplace-store'

type CatalogSource = Pick<PluginMarketplaceGitSource, 'url' | 'ref'>

function sameCatalog(left: CatalogSource, right: CatalogSource): boolean {
  return left.url === right.url && left.ref === right.ref
}

function findInternalCatalog(
  source: CatalogSource,
  capabilities: MioCloudCapabilities | undefined
) {
  return capabilities?.teamPolicy?.internalCatalogs?.find((catalog) => sameCatalog(catalog, source))
}

export function isOfficialPluginChannel(source: CatalogSource): boolean {
  return (
    source.ref === OFFICIAL_MARKETPLACE_GIT_SOURCE.ref && isOfficialMarketplaceGitSource(source.url)
  )
}

export function getCatalogManagingTeams(
  source: CatalogSource,
  capabilities: MioCloudCapabilities | undefined
): string[] | undefined {
  if (!findInternalCatalog(source, capabilities)) {
    return undefined
  }
  return (
    capabilities?.teamPolicy?.internalCatalogAttribution?.find(({ catalog }) =>
      sameCatalog(catalog, source)
    )?.teamNames ?? []
  )
}

export function isCommunityPluginChannel(source: CatalogSource): boolean {
  return (
    source.ref === COMMUNITY_MARKETPLACE_GIT_SOURCE.ref &&
    isSameGitRepository(source.url, COMMUNITY_MARKETPLACE_GIT_SOURCE.url)
  )
}

export function allowsTeamCatalogSource(
  source: CatalogSource,
  capabilities: MioCloudCapabilities | undefined
): boolean {
  if (!hasMioCloudPluginPolicy(capabilities)) {
    return !findInternalCatalog(source, capabilities)
  }
  if (capabilities?.flags[flags.plugins] === false) {
    return false
  }
  if (findInternalCatalog(source, capabilities)) {
    return true
  }
  if (isOfficialPluginChannel(source)) {
    return capabilities?.flags[flags.officialPlugins] !== false
  }
  if (isCommunityPluginChannel(source)) {
    return capabilities?.flags[flags.communityPlugins] !== false
  }
  return capabilities?.flags[flags.allowMemberSources] !== false
}

export function teamPluginPolicyRules(
  capabilities: MioCloudCapabilities | undefined
): readonly RequiredPluginRule[] | undefined {
  return hasMioCloudPluginPolicy(capabilities)
    ? capabilities?.teamPolicy?.requiredPluginRules
    : undefined
}

export class PluginMarketplaceTeamPolicy {
  constructor(private readonly getCapabilities?: () => MioCloudCapabilities | undefined) {}

  allows(source: PluginMarketplaceGitSource, capabilities = this.getCapabilities?.()): boolean {
    return allowsTeamCatalogSource(source, capabilities)
  }

  requiredPluginRules(): readonly RequiredPluginRule[] | undefined {
    return teamPluginPolicyRules(this.getCapabilities?.())
  }

  isDefaultOfficialSource(source: CatalogSource): boolean {
    return this.getCapabilities?.()
      ? isOfficialPluginChannel(source)
      : isOfficialMarketplaceGitSource(source.url)
  }

  managedByTeams(source: CatalogSource): string[] | undefined {
    if (!hasMioCloudPluginPolicy(this.getCapabilities?.())) {
      return undefined
    }
    return getCatalogManagingTeams(source, this.getCapabilities?.())
  }

  isManaged(sourceId: string, capabilities = this.getCapabilities?.()): boolean {
    if (!hasMioCloudPluginPolicy(capabilities)) {
      return false
    }
    return (
      capabilities?.teamPolicy?.internalCatalogs?.some(
        (source) => marketplaceSourceId(source) === sourceId
      ) ?? false
    )
  }

  async list(store: PluginMarketplaceStore): Promise<PluginMarketplaceRegisteredSource[]> {
    const capabilities = this.getCapabilities?.()
    const sources = await store.listSources()
    if (!capabilities) {
      return [...sources]
    }
    const visible = sources.filter(({ source }) => this.allows(source, capabilities))
    const visibleIds = new Set(visible.map(({ id }) => id))
    for (const source of hasMioCloudPluginPolicy(capabilities)
      ? (capabilities.teamPolicy?.internalCatalogs ?? [])
      : []) {
      const id = marketplaceSourceId(source)
      if (!visibleIds.has(id) && this.allows(source, capabilities)) {
        visibleIds.add(id)
        visible.push({ id, source, addedAt: capabilities.refreshedAt })
      }
    }
    return visible
  }
}
