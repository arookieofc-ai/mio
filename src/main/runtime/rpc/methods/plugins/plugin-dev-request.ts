import { hostAdminMethod } from '../method-by-permission'
import { PluginDevRequestParams } from '../../../../../shared/rpc-contract/plugins/plugins-params'
import { requestPluginDevPanelHandler } from '../../../../plugins/development/plugin-dev-panel-request'
import { requirePluginService } from './plugins'

export const PLUGIN_DEV_REQUEST_METHODS = [
  // Why host-admin: it runs plugin code on the host, like plugins.devEmit.
  hostAdminMethod('plugins.devRequest', PluginDevRequestParams, async (params, ctx) => {
    const service = requirePluginService()
    await service.whenReady()
    return requestPluginDevPanelHandler({
      service,
      target:
        params.pluginKey !== undefined
          ? { pluginKey: params.pluginKey }
          : { path: params.path ?? '' },
      name: params.name,
      input: params.input,
      panel: params.panel,
      timeoutMs: params.timeoutMs,
      signal: ctx.signal
    })
  })
]
