import { hostname } from 'node:os'
import { hostAdminMethod } from '../method-by-permission'
import type { RpcContext } from '../../core'
import {
  PluginCatalogAddParams,
  PluginCatalogRemoveParams,
  PluginInstallParams,
  PluginUninstallParams,
  PluginUpdateParams
} from '../../../../../shared/rpc-contract/plugins/plugins-params'
import {
  PLUGIN_NOT_FOUND_CODE,
  PluginCliError
} from '../../../../../shared/plugins/approval/plugin-cli-approval'
import type { Store } from '../../../../persistence/loading-store/store'
import type { PluginConsentRequest } from '../../../../../shared/plugins/approval/plugin-consent-request'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import { listPluginsForClients } from '../../../../plugins/discovery/plugin-client-list'
import type { PluginService } from '../../../../plugins/plugin-service'
import type { PluginCliCatalogs } from '../../../../plugins/cli/plugin-cli-catalog-candidates'
import {
  installPluginFromCli,
  type PluginCliInstallDeps
} from '../../../../plugins/cli/plugin-cli-install'
import {
  updateAllApprovalError,
  updateAllPluginsFromCli,
  updatePluginFromCli
} from '../../../../plugins/cli/plugin-cli-update'
import {
  addPluginCatalogFromCli,
  listPluginCatalogsFromCli,
  removePluginCatalogFromCli
} from '../../../../plugins/cli/plugin-cli-catalogs'
import { uninstallInstalledPlugin } from '../../../../plugins/installation/plugin-uninstall'
import { assertPluginSystemEnabled } from '../../../../plugins/development/plugin-dev-folders'

/** What install, update, uninstall and catalog RPCs need beyond the plugin service. */
export type PluginInstallRpcServices = {
  pluginService: PluginService
  catalogs: PluginCliCatalogs
  applyConsent: (request: PluginConsentRequest) => Promise<void>
  store: Pick<Store, 'getSettings' | 'updateSettings'>
  afterUninstall?: (pluginKey: string) => Promise<void>
}

let installServicesForRpc: PluginInstallRpcServices | null = null

export function setPluginInstallServicesForRpc(services: PluginInstallRpcServices | null): void {
  installServicesForRpc = services
}

async function requireInstallServices(): Promise<PluginInstallRpcServices> {
  if (!installServicesForRpc) {
    throw new Error('Plugin installs are not available on this runtime')
  }
  await installServicesForRpc.pluginService.whenReady()
  return installServicesForRpc
}

function installDeps(
  services: PluginInstallRpcServices,
  context: RpcContext
): PluginCliInstallDeps {
  return {
    service: services.pluginService,
    catalogs: services.catalogs,
    applyConsent: services.applyConsent,
    // Why the hostname: a credential fix must happen on the machine whose Git ran.
    executionHost: `the Mio host (${hostname()})`,
    caller: context.caller
  }
}

async function listEntry(
  service: PluginService,
  pluginKey: string
): Promise<PluginHostListEntry | null> {
  return (
    (await listPluginsForClients(service)).find((entry) => entry.pluginKey === pluginKey) ?? null
  )
}

export const PLUGIN_INSTALL_METHODS = [
  // Git runs on this host with its own credentials and no prompts; code needs the approve flag.
  hostAdminMethod('plugins.install', PluginInstallParams, async (params, context) => {
    const services = await requireInstallServices()
    const outcome = await installPluginFromCli(
      installDeps(services, context),
      params.source,
      params.approvalFingerprint
    )
    return { ...outcome, plugin: await listEntry(services.pluginService, outcome.pluginKey) }
  }),
  hostAdminMethod('plugins.update', PluginUpdateParams, async (params, context) => {
    const services = await requireInstallServices()
    const deps = installDeps(services, context)
    if (params.pluginKey === undefined) {
      const result = await updateAllPluginsFromCli(deps)
      const approval = updateAllApprovalError(result)
      if (approval) {
        throw approval
      }
      return result
    }
    return updatePluginFromCli(deps, params.pluginKey, params.approvalFingerprint)
  }),
  hostAdminMethod('plugins.uninstall', PluginUninstallParams, async (params) => {
    const services = await requireInstallServices()
    assertPluginSystemEnabled(services.pluginService)
    const removed = await uninstallInstalledPlugin({
      pluginService: services.pluginService,
      store: services.store,
      afterRemove: services.afterUninstall,
      pluginKey: params.pluginKey
    })
    if (!removed) {
      throw new PluginCliError(
        PLUGIN_NOT_FOUND_CODE,
        `${params.pluginKey} is not an installed plugin that can be removed.`,
        {
          pluginKey: params.pluginKey,
          nextSteps: [
            'Plugins bundled with Mio cannot be removed; disable them with `mio plugin disable`.',
            'Remove a development folder with `mio plugin dev unload`.'
          ]
        }
      )
    }
    return { pluginKey: params.pluginKey, removed: true }
  }),
  hostAdminMethod('plugins.catalogList', null, async () => {
    const services = await requireInstallServices()
    return listPluginCatalogsFromCli(catalogDeps(services))
  }),
  hostAdminMethod('plugins.catalogAdd', PluginCatalogAddParams, async (params) => {
    const services = await requireInstallServices()
    return addPluginCatalogFromCli(catalogDeps(services), params)
  }),
  hostAdminMethod('plugins.catalogRemove', PluginCatalogRemoveParams, async (params) => {
    const services = await requireInstallServices()
    return removePluginCatalogFromCli(catalogDeps(services), params.catalog)
  })
]

function catalogDeps(services: PluginInstallRpcServices) {
  return {
    catalogs: services.catalogs,
    host: { executionHost: `the Mio host (${hostname()})` },
    service: services.pluginService
  }
}
