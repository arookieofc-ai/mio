import type { BackendCoreProfileShutdown } from './core-profile-shutdown'
import type { BackendServiceCleanup } from './service-composition'
import { setNetworkProxySettingsSource } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { installAgentResourceLimitSettingsSource } from '../agent-resource-governor/agent-resource-governor'
import type { createMiodProfileStateStartup } from '../miod/profile-state/miod-profile-state-startup'

type TimedStartup = <T>(name: string, run: () => Promise<T>) => Promise<T>
type CreateProfileStateStartup = typeof createMiodProfileStateStartup

export async function startCoreProfileRuntime(args: {
  runtimeUserDataPath: string
  desktopLauncher: boolean
  localDesktop: boolean
  timed: TimedStartup
  profileShutdown: BackendCoreProfileShutdown
  registerCleanup: (cleanup: BackendServiceCleanup) => void
  createProfileStateStartup: CreateProfileStateStartup
}): Promise<Awaited<ReturnType<CreateProfileStateStartup>>> {
  const profileOptions = {
    desktopLauncher: args.desktopLauncher,
    localDesktop: args.localDesktop
  }
  const profile = await args.timed('profile', () =>
    args.createProfileStateStartup(args.runtimeUserDataPath, profileOptions)
  )
  args.profileShutdown.store = profile.store
  setNetworkProxySettingsSource(() => profile.store.getSettings())
  args.registerCleanup(() => setNetworkProxySettingsSource(null))
  installAgentResourceLimitSettingsSource(() => profile.store.getSettings(), args.registerCleanup)
  return profile
}
