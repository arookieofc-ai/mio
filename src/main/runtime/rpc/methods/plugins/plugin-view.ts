import { hostAdminMethod } from '../method-by-permission'

export type PluginViewDesktopSurface = {
  open(params: unknown): Promise<unknown>
  shot(params: unknown): Promise<unknown>
  shotEditor(params: unknown): Promise<unknown>
  shotChrome(params: unknown): Promise<unknown>
  shotReplay(params: unknown): Promise<unknown>
}
import {
  PluginOpenParams,
  PluginShotChromeParams,
  PluginShotEditorParams,
  PluginShotParams,
  PluginShotReplayParams
} from '../../../../../shared/rpc-contract/plugins/plugins-params'

// Desktop only: a headless `mio serve` has no window to show or capture a plugin in.
let pluginViewForRpc: PluginViewDesktopSurface | null = null

// Async so a host that finds its view late can still answer these calls.
async function requirePluginView(): Promise<PluginViewDesktopSurface> {
  if (!pluginViewForRpc) {
    throw new Error('Showing plugin panels is only available in the Mio desktop app')
  }
  return pluginViewForRpc
}

export const PLUGIN_VIEW_METHODS = [
  // Renderer state only: the window is never shown, raised or focused.
  hostAdminMethod('plugins.open', PluginOpenParams, async (params) =>
    (await requirePluginView()).open(params)
  ),
  hostAdminMethod('plugins.shot', PluginShotParams, async (params) =>
    (await requirePluginView()).shot(params)
  ),
  hostAdminMethod('plugins.shotEditor', PluginShotEditorParams, async (params) =>
    (await requirePluginView()).shotEditor(params)
  ),
  hostAdminMethod('plugins.shotChrome', PluginShotChromeParams, async (params) =>
    (await requirePluginView()).shotChrome(params)
  ),
  // Never opens the plugin's panel or reaches its guest or worker; see plugin-view-replay-shot.
  hostAdminMethod('plugins.shotReplay', PluginShotReplayParams, async (params) =>
    (await requirePluginView()).shotReplay(params)
  )
]
