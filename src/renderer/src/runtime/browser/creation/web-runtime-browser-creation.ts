import { useAppStore } from '../../../store/index'
import { registerPairedBrowserTabCreator } from '../../../store/slices/browser/tabs/paired-browser-tab-creator'
import type { CreateWebRuntimeSessionBrowserTabArgs } from './web-runtime-browser-creation-context'
import { createWebRuntimeSessionBrowserTabOnHost } from './web-runtime-browser-tab-host-creation'

export type { CreateWebRuntimeSessionBrowserTabArgs } from './web-runtime-browser-creation-context'
export { createWebRuntimeSessionBrowserTabOnHost } from './web-runtime-browser-tab-host-creation'

export async function createWebRuntimeSessionBrowserTab(
  args: CreateWebRuntimeSessionBrowserTabArgs
): Promise<boolean> {
  const environmentId =
    args.environmentId?.trim() ??
    useAppStore.getState().settings?.activeRuntimeEnvironmentId?.trim() ??
    null
  return environmentId ? createWebRuntimeSessionBrowserTabOnHost(args, environmentId) : false
}

registerPairedBrowserTabCreator(createWebRuntimeSessionBrowserTab)
