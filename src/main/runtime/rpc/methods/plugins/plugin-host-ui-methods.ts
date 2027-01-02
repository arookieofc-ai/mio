import { PLUGIN_CONTENT_PACK_METHODS } from './plugin-content-pack-methods'
import { PLUGIN_MARKETPLACE_RPC_METHODS } from './plugin-marketplace-rpc-methods'
import { PLUGIN_PANEL_STATE_METHODS } from './plugin-panel-state-methods'

export {
  setPluginHostUiServicesForRpc,
  type PluginHostUiRpcServices
} from './plugin-host-ui-context'

export const PLUGIN_HOST_UI_METHODS = [
  ...PLUGIN_CONTENT_PACK_METHODS,
  ...PLUGIN_PANEL_STATE_METHODS,
  ...PLUGIN_MARKETPLACE_RPC_METHODS
]
