import {
  hasMioCloudPluginPolicy,
  MIO_CLOUD_TEAM_POLICY_FLAGS as flags
} from '../../../shared/mio-profiles/mio-cloud-team-policy'
import { allowsTeamCatalogSource } from '../catalog/plugin-marketplace-team-policy'
import type {
  PluginBlockNotice,
  PluginKillListEntry
} from '../../../shared/plugins/catalog/plugin-kill-list'
import type {
  PluginInstallSource,
  PluginLockEntry
} from '../../../shared/plugins/installation/plugin-install-lockfile'
import { getActiveTeamCapabilities } from '../../mio-profiles/cloud-auth/active-team-capabilities'
import { requiredPluginInstallError } from './required-plugin-release-policy'

export function teamAllowsMemberPluginSource(): boolean {
  const capabilities = getActiveTeamCapabilities()
  if (!hasMioCloudPluginPolicy(capabilities)) {
    return true
  }
  return (
    capabilities?.flags[flags.plugins] !== false &&
    capabilities?.flags[flags.allowMemberSources] !== false
  )
}

export function assertTeamAllowsUncatalogedPlugin(): void {
  if (!teamAllowsMemberPluginSource()) {
    throw new Error('Your team manages which plugin catalogs you can install from.')
  }
}

export function teamAllowsPluginInstallSource(source: PluginInstallSource): boolean {
  switch (source.kind) {
    case 'bundled':
      return true
    case 'marketplace':
      return allowsTeamCatalogSource(source.marketplace, getActiveTeamCapabilities())
    case 'git':
    case 'local-path':
      return teamAllowsMemberPluginSource()
  }
}

export function findTeamPluginBlock(
  pluginKey: string
): (PluginKillListEntry & PluginBlockNotice) | null {
  const capabilities = getActiveTeamCapabilities()
  return hasMioCloudPluginPolicy(capabilities) &&
    capabilities?.teamPolicy?.blockedPlugins?.includes(pluginKey)
    ? { pluginKey, team: true, reason: 'Blocked by your team.' }
    : null
}

export function getRequiredTeamPlugins(): readonly string[] | undefined {
  const capabilities = getActiveTeamCapabilities()
  return hasMioCloudPluginPolicy(capabilities) && capabilities?.flags[flags.plugins] !== false
    ? capabilities?.teamPolicy?.requiredPlugins
    : undefined
}

export function teamDevelopmentPluginError(pluginKey: string): string | null {
  if (!teamAllowsMemberPluginSource()) {
    return 'Development folders are turned off by your team.'
  }
  return getRequiredTeamPlugins()?.includes(pluginKey)
    ? 'This development folder uses a plugin ID required by your team.'
    : null
}

export function isCompliantTeamPluginInstall(
  entry: Pick<PluginLockEntry, 'pluginKey' | 'version' | 'source'>
): boolean {
  return teamAllowsPluginInstallSource(entry.source) && requiredPluginInstallError(entry) === null
}

export function isRequiredTeamPluginInstall(
  entry: Pick<PluginLockEntry, 'pluginKey' | 'version' | 'source'> | undefined
): boolean {
  return Boolean(
    entry &&
    getRequiredTeamPlugins()?.includes(entry.pluginKey) &&
    isCompliantTeamPluginInstall(entry)
  )
}

export function assertPluginIsNotRequired(entry: PluginLockEntry | undefined): void {
  if (isRequiredTeamPluginInstall(entry)) {
    throw new Error('This plugin is required by your team.')
  }
}
